# Editor: tablas

- [Formato markdown de la tabla](#formato-markdown-de-la-tabla)
- [Ancho de columna](#ancho-de-columna)
- [Inserción](#inserción)
- [Caja de la tabla y selección visible](#caja-de-la-tabla-y-selección-visible)
- [Operaciones de tabla](#operaciones-de-tabla)
- [Controles de tabla](#controles-de-tabla)
- [Atajos de teclado](#atajos-de-teclado)
- [Portapapeles de tablas](#portapapeles-de-tablas)
- [Imágenes en el portapapeles](#imágenes-en-el-portapapeles)

Tablas pipe GFM en el Markdown de la sección; `Table` de TipTap con `resizable: false`
(`editorExtensions.ts`: sin el redimensionado de prosemirror-tables ni su `TableView`). El round-trip
general está en `.agents/context/editor/markdown.md`.

## Formato markdown de la tabla

Cabecera obligatoria en la fila 0, alineación por columna (`:---:`), saltos de celda como `<br>` y
ancho de columna opcional en el número de guiones del separador (formato y reglas en
`.agents/context/note-format.md` § "Tablas: ancho de columna (cuerpo de sección)").

### Qué abre una tabla (`isTableStart`)

`isTableStart` en `markdownHtml.ts` es la única función que decide si un par cabecera + separador abre
tabla; la usan `blockKind` y `containsMarkdownTable` (y por él el pegado vía `looksLikeMarkdown`).

- **Una columna:** separador de una celda (`TABLE_SEPARATOR_1COL_RE`: `| --- |`, `|---`, `--- |`…) con
  al menos un `|` (un `---` a secas es HR) y solo bajo una cabecera de una celda, como en GFM. Motivo:
  `deleteColumn` deja bajar a una columna y esa tabla tiene que releerse como tabla.
- **Separadores cortos:** como en GFM, una celda del separador vale con un guion o más (`|-|-|`,
  `| :-: |`), en los dos regex. Lo que evita confundir prosa con tabla no es el número de guiones sino
  que la línea sea solo `|`, `:`, `-` y espacios con al menos un `|`. Menos de 10 guiones es columna
  automática, así que al guardar se reescriben como `---`.
- **Filas más anchas que la cabecera:** `mdTableToHtml` descarta las celdas sobrantes, como GFM (solo
  pasa con markdown escrito a mano).
- Las filas llegan hasta la primera línea sin `|`; lo pegado debajo es un bloque propio.

### Celdas con varios bloques

La celda es `block+` (Enter crea otro párrafo; se puede pegar una lista o código), pero una fila
markdown es una línea. `tableElToMd` escribe los bloques de la celda uno por línea, separados por `<br>`
(`cellLines`), para no pegar textos sin separador. Listas y código conservan el texto, no la
estructura. Una celda con contenido inline directo (HTML de imports) se escribe tal cual.

## Ancho de columna

### Modelo (`src/lib/tableWidth.ts`)

- Sin cambios de esquema: el `colwidth` de las celdas (array `[n]` de prosemirror-tables) con semántica
  NoteFlow, n = guiones (10…80), no px; `null` = automática. 1 guion = 0,5 × font-size.
- **Invariante:** toda celda de una columna lleva el `colwidth` de su cabecera (que es lo que se
  guarda). prosemirror-tables trata celdas de una columna con anchos distintos como un problema del
  `TableMap` (`fixTables` las «arregla» y `tableOps` rechaza la tabla como si tuviera celdas
  combinadas), así que todo lo que construye celdas lo respeta.
- HTML propio: `data-nf-colw="n"` + `style="--nf-colw: n"`. Es el único origen al parsear: el
  `colwidth` en px de otros editores ProseMirror no se lee. Lo emiten `mdTableToHtml` (previews, resumen)
  y el `renderHTML` del atributo en el editor (`columnWidthAttribute`); `tableElToMd` lo lee de la
  celda de cabecera. En el esquema `plain` ni se lee ni se escribe.
- Helpers: `widthFromDashes` (lectura: ≤9 → null, >80 → 80), `clampColumnWidth` (comandos y arrastre:
  redondea y acota a 10…80), `minWidthForHeader`, `widthFromPx`/`pxFromWidth`. Tests en
  `tests/lib/tableWidth.test.ts` y `tests/lib/markdownHtml.test.ts`.

### `<table>` sin anchos en px (`NoteTable`)

El `renderHTML` de TipTap pone `style="width: Npx"` en la `<table>` cuando todas las columnas tienen
`colwidth`; con guiones como unidad eso rompe la caja de scroll. `NoteTable` (`editorExtensions.ts`)
siempre renderiza como TipTap lo hace sin anchos, así el HTML de una tabla sin anchos no cambia.

### Dónde se leen los anchos

Opción `columnWidths` de `htmlFromMarkdown` (por defecto true; siempre off con `plain`): false en el
pegado de markdown como texto y en el chat. Los snippets sí leen anchos (`snippetCommands.ts`: los
escribe el usuario y se leen como una nota).

### Cómo se ve el ancho

Con ancho, la columna mide máx(n guiones, palabra más larga de la cabecera): el `td` lleva
`overflow-wrap: anywhere` (un texto largo nunca la ensancha) y el `th` `overflow-wrap: normal`, así la
cabecera nunca se parte letra a letra. El `th` va a `0.8em`, por eso su ancho se multiplica por
`0.625em` en vez de `0.5em`. Casos aceptados en que se ve más ancha que lo guardado sin cambiar el
markdown: cabecera renombrada con una palabra más larga, ancho escrito a mano, imagen en línea más
ancha. El par `data-nf-colw-live`/`--nf-colw-live` (vista previa del arrastre) gana al ancho propio.

## Inserción

`src/lib/tableInsert.ts` (pura; tests en `tests/lib/tableInsert.test.ts`): `insertTableTr(state, size)`
es una transacción, siempre con cabecera y `rows` contando la cabecera; caret en la primera celda.
`tableInsertPos(selection)` decide dónde:

- Dentro de una lista (un ítem solo admite `paragraph+ list*`) o de una tabla (`tableElToMd` no sabe
  escribir tablas anidadas) → justo después de la lista o tabla más externa. Dentro de una cita sigue
  en la cita, que sí se serializa con `> | … |`.
- Con una NodeSelection de bloque (tablero kanban) → detrás del nodo en vez de sustituirlo.
- Si no, en la selección, como `insertTable` de TipTap.

Mínimo 1 columna (`TABLE_MIN_COLS`). Toolbar: fuera de una tabla el botón abre el selector N×M
(`TableSizePicker.tsx`); dentro abre el menú de celda. Slash `/table` (keywords sin traducir) inserta
3×3 y solo se ofrece donde `canInsertTableHere`; también en notas vinculadas, porque es markdown
estándar. El selector toma las teclas en captura en `window` porque el foco sigue en el editor.

## Caja de la tabla y selección visible

- Sin `div.tableWrapper` (TipTap solo lo crea con `resizable: true`, y `renderWrapper` cambiaría la
  salida de `getHTML()`): la `<table>` es la caja de scroll (`display: block`, `overflow-x: auto`) y el
  `<tbody>` es la caja de tabla (`display: table; width: max-content`). Motivo: con las filas en la caja
  anónima de una `<table>` en bloque, el navegador estrechaba las columnas hasta el mínimo antes de
  hacer scroll. Columnas sin ancho: entre `min-width: 5em` y `max-width: 22em`; si no caben, scroll
  horizontal. En las tarjetas del resumen (`.note-grid-body`, sin scroll) el `<tbody>` vuelve a
  `table-row-group` y la tabla se recorta.
- Con Readable, `.ProseMirror > table` lleva `min-width: min(--readable-col, 100%)` con `!important`,
  para ganar al `min-width` inline que escribe `renderHTML` de TipTap.
- **Celda activa:** el DOM no marca dónde está un cursor de texto (prosemirror-tables solo marca
  `.selectedCell` en una CellSelection; `:focus-within` no sirve porque el foco es la raíz
  contenteditable). `ActiveTableCell.ts` (extensión de comportamiento en `Editor.tsx`) pone la
  decoración de nodo `nf-active-cell` en la celda que contiene toda la selección (`activeCellRange` en
  `src/lib/tableActiveCell.ts`).
- **Rango:** el contorno del rectángulo se hace solo con CSS (`:has()` sobre vecinos no seleccionados),
  posible porque una CellSelection en markdown siempre es rectangular. El `::selection` transparente de
  `.ProseMirror-hideselection` se refuerza solo dentro de `table`: toda NodeSelection pone esa clase y
  los enlaces a sección dependen de ese tinte para verse seleccionados.

## Operaciones de tabla

Todos los controles de tabla (asas, menús, «+», arrastre, clic derecho, toolbar), los atajos y el
portapapeles usan estos comandos; los de TipTap/prosemirror-tables no se usan desde la UI.

### Contrato de `tableOps.ts`

`src/components/Editor/tableOps.ts`: comandos estilo ProseMirror `(state, dispatch?) => boolean`,
testeables sin vista. Sin `dispatch` solo responden si se pueden ejecutar (habilitar menús); con él
despachan una sola transacción. `runTableCommand`/`canRunTableCommand` los adaptan a un `Editor` de
TipTap (false si es de solo lectura). `tableActionCommand(action, target)` traduce una acción de menú.
Los comandos con índices actúan sobre `{ tablePos }` o, por defecto, sobre la tabla más interna
alrededor de la selección; los `…Selected…` actúan siempre sobre la selección.

### Invariantes de las operaciones

- Fila 0 = cabecera (`tableHeader`), fija y obligatoria; resto = `tableCell`. Los comandos
  estructurales reconstruyen las filas en una transacción y normalizan los tipos de celda (una tabla
  pegada cuya fila 0 no era cabecera la gana al primer cambio).
- Alineación y ancho son por columna: toda celda lleva los de su cabecera.
- Tablas con celdas combinadas (solo vía HTML pegado): todos los comandos → false.
- Un comando que no cambia nada devuelve true sin transacción (ordenar lo ya ordenado, vaciar lo vacío,
  alinear lo alineado, poner el ancho que ya tiene).

### Selección resultante

La selección sigue a sus celdas (mover, ordenar, insertar y duplicar no la sacan de su celda; con
contenido idéntico conserva el offset). Una CellSelection pasa a ser el rectángulo que envuelve todas
sus celdas mapeadas, pero nunca crece sobre celdas no seleccionadas: si el rectángulo incluiría alguna
(dos filas que un orden separa), pasa a cursor al inicio de la celda donde acabó el cabezal. Motivo: un
«eliminar filas» posterior no puede borrar filas ajenas. Si las celdas desaparecen, cursor al inicio de
la celda que ocupa su lugar.

### Reglas por comando

- Mover fila solo entre filas de cuerpo. Mover o duplicar una columna lleva su alineación y su ancho.
- Duplicar fila → copia debajo (la cabecera duplicada es una fila de cuerpo). Duplicar columna → a la
  derecha.
- Insertar fila: sus celdas heredan alineación y ancho de la cabecera de su columna. Insertar columna:
  sin alineación ni ancho. La fila que añade `Tab` en la última celda (`addRowAfter`, sin atributos)
  recibe el ancho del `fixTables` en la misma transacción; la alineación no.
- `setColumnWidth(col, width | null)`: `setNodeMarkup` en todas las celdas, conserva la selección.
- Vaciar deja cada celda con un párrafo vacío y sus atributos. `clearColumn` deja intacta su cabecera
  (el nombre de la columna).
- Eliminar filas que incluyen la cabecera elimina solo las de cuerpo; una tabla solo-cabecera es
  válida. Eliminar columnas: false solo si no quedaría ninguna (`MIN_TABLE_COLUMNS` = 1).
- `deleteTable` borra el nodo entero (también con celdas combinadas); si era el único bloque queda un
  párrafo vacío.

### Datos puros (`src/lib/tableData.ts`)

- `parseCellNumber`: signo y un separador decimal `.` o `,`; la forma `1,234` (1-3 cifras + coma + 3
  cifras) no es número porque en inglés son miles. Conservador: mejor texto que un valor mal leído.
- `sortOrder`: numérico si `isNumericColumn`, si no `Intl.Collator` con `numeric: true` («item 2» <
  «item 10»). Vacías siempre al final y estable en los dos sentidos: desc no es el reverse de asc.
- `summarizeCells` redondea la suma a los decimales máximos de las entradas (0.1 + 0.2 = 0.3).
  `formatCellNumber` nunca da `-0`.
- `cellsToMarkdown` escribe como `tableElToMd` (texto tal cual: markdown dentro vuelve a ser markdown).
  `cellsToTsv` entrecomilla estilo Excel. `parseDelimited` es RFC 4180 tolerante y rellena filas
  irregulares.
- `looksLikeTabularText` detecta solo TSV de hoja de cálculo (≥2 filas y columnas iguales, ninguna
  columna vacía, primera columna que no sean marcadores de lista, no una tabla pipe). Nunca da true con
  CSV, porque la prosa con comas es demasiado común: leer CSV es decisión explícita del llamador.

Tests: `tests/lib/tableOps.test.ts` (esquema real + `load`/`save` del harness: markdown resultante,
round-trip, una transacción = un `undo`, invariante de cabecera) y `tests/lib/tableData.test.ts`.

## Controles de tabla

Asas, menús, «+», arrastre, redimensionado y pastilla de resumen sobre los comandos de
§ "Operaciones de tabla". Capa única por editor en `src/components/Editor/TableControls.tsx`; lógica
pura (geometría, destinos de arrastre, colocación y contenido de menús) en `src/lib/tableControls.ts`,
con tests en `tests/lib/tableControls.test.ts`.

### Sin NodeView ni clases en el DOM de ProseMirror

Formato y esquema intactos: sin NodeView de tabla y sin clases en el DOM que gestiona ProseMirror, porque
un cambio de atributo en una celda dispara su relectura del DOM. Todo lo visual va en una capa aparte
o en decoraciones. El `tablePos` se resuelve de nuevo en cada acción (`tablePosOfDom`/`tableDomAt` en
`tableDom.ts`).

### Un paso de deshacer propio por acción

prosemirror-history fusiona transacciones adyacentes a menos de 500 ms (`newGroupDelay`) y reconstruir
la tabla siempre es adyacente a la última edición en ella (doble clic en «+» volvía con un solo Ctrl+Z).
Por eso todo lo que cambia el documento desde los controles pasa por `runControlCommand`
(`tableMenus.ts`) → `dispatchOwnUndoStep` (`tableOps.ts`, el mismo que usan los atajos): marca la
transacción con `closeHistory` y despacha justo después un `closeHistory(view.state.tr)` vacío con
`addToHistory: false`, así lo siguiente también abre grupo. `runTableCommand` no lo hace. Seleccionar
una línea o poner el cursor no es paso. Insertar una tabla nueva no pasa por aquí.

### Dónde se montan

Solo si el editor es editable. Sí en stickies (sin toolbar, las asas y el clic derecho son su única vía)
y en notas vinculadas, salvo el ancho de columna (`columnWidths={!plain}`: es sintaxis propia de
NoteFlow). No en previews, resumen ni chat, que no usan `Editor`.

### Capa y tabla activa

La capa tiene `pointer-events: none` salvo los controles visibles. Tabla activa: la del arrastre o la
del menú abierto; si no, la que está bajo el puntero incluidos sus gutters (`hoverZone`, sin pasar de
`roomBottom`, para que la primera línea del bloque siguiente no cuente como la tabla); si no, la de la
selección. Tablas con celdas combinadas: sin asas, y el clic derecho solo ofrece *Delete table*. Recalcula
en un rAF con `pointermove`, scroll en captura (también el horizontal de cada tabla), `ResizeObserver` y
cada transacción.

### Asas

- Las asas siguen a las celdas sin animar la posición (solo crecer, opacidad y color), para no quedar
  atrás con scroll o ediciones.
- Los menús de asa se anclan en el rect calculado del asa crecida (`handleAnchor`), no en su rect del
  DOM, que podía estar a media transición.
- El acento de «seleccionada» se lee del estado en el render, no del layout medido en el rAF.
- Clic = seleccionar la línea + su menú, sin `scrollIntoView` (la cabeza de una columna alta puede
  quedar muy abajo). La cabecera lleva candado y no se arrastra.
- La rueda sobre asas y «+» se reenvía al scroller, porque están fuera de él.

### Barras «+»

Regla: solo en sitio que es de la tabla, nunca encima de otro contenido (una barra sobre la primera
línea del párrafo siguiente se comía el clic). `plusBars` las encoge a lo que quepa y no las dibuja por
debajo de `MIN_PLUS_SIZE`; añadir sigue en los menús.

- **Fila:** en la franja bajo las filas hasta `roomBottom` (fondo de la `<table>` + su `margin-bottom`
  medido, recortado al bloque siguiente). El editor editable reserva ese margen siempre
  (`table { margin-bottom: 1.75rem }`), sin saltos de layout al pasar el ratón; 1.75rem para que la
  pastilla también quepa bajo la barra de scroll de una tabla ancha. Con la pastilla visible, la barra
  solo ocupa el ancho a su derecha: nunca se pisan.
- **Columna:** a la derecha de las filas, en el padding derecho del `.ProseMirror`, nunca encima de las
  celdas (robaba los clics de la última columna). Con el índice flotante visible ese padding es su
  reserva y el índice queda por encima de la capa.
- Tests: la barra de fila nunca corta el bloque siguiente y la de columna nunca empieza antes del borde
  de las filas.

### Pastilla de resumen

Con una CellSelection de 2+ celdas, bajo la tabla de la selección, en la misma franja que la «+» de
fila. Si la franja no tiene sitio no se dibuja (es solo una lectura). `pointer-events: none`,
`role="status"`. Regla de la cabecera (`selectionStats`): la fila de cabecera nunca se suma; si la
selección empieza en la cabecera y sigue en el cuerpo, la fila 0 se excluye también de los recuentos;
una selección de solo cabecera se cuenta como celdas, nunca como números. Usa `getSelectedCellsData` +
`summarizeCells`; números en el idioma de la UI (`formatCellNumber`).

### Redimensionar columna

- Franja invisible en el borde derecho de cada columna, solo con `columnWidths`, nunca durante un
  arrastre de reordenar ni con un menú abierto, y nunca sobre las asas de fila ni la «+» de columna.
- El ancho de partida es el medido en pantalla y el nuevo va a pasos de 1 guion, hasta 80 y nunca por
  debajo de la palabra más larga de la cabecera (`minWidthForHeader` sobre `headerMinContentPx`, que
  mide con un `Range` por palabra sin tocar la celda): lo que se ve al soltar es lo que se guarda.
- **Vista previa por decoración** (`TableColumnResize.ts`): estado de plugin cambiado con transacciones
  solo-meta (`addToHistory: false`: ni documento, ni guardado, ni historial) que ponen
  `data-nf-colw-live`/`--nf-colw-live`. Trampa: con los mismos nombres que el ancho real, al quitar la
  decoración ProseMirror borraba también el ancho de la celda tras un arrastre cancelado.
- Al soltar, una transacción `setColumnWidth` vía `runControlCommand`. `Esc` cancela, y también un
  `pointermove` con el botón ya suelto (se perdió el `pointerup` fuera de la ventana; sin esto seguiría
  redimensionando hasta el siguiente clic). Doble clic = ancho automático.

### Arrastre de filas y columnas

Pointer events + `pointerDrag.ts`, como el kanban. Al empezar se selecciona la línea, así queda
seleccionada en su sitio nuevo. Soltar en su propio hueco es no-op. Una fila sobre la cabecera está
bloqueada. `Esc` cancela; el clic posterior se traga (`swallowNextClick`).

### Menús de tabla

- `TableMenu` (portal `fixed`) nunca más alto que la ventana, con scroll dentro y `placeMenu` calculado
  con esa altura recortada, para que las últimas entradas (Sort, Clear, Delete table) no queden fuera
  en una sticky pequeña.
- El habilitado lo deciden los comandos (`can(action)` = `canRunTableCommand(…)`); la lib solo añade
  el motivo. Excepción: *Reset width* se deshabilita si la columna no tiene ancho, porque
  `setColumnWidth(col, null)` «puede» correr como no-op. Las imposibles van deshabilitadas, no ocultas,
  con `aria-disabled` (no `disabled`) para que se vea el `title` con el motivo.
- Las entradas se reconstruyen en cada transacción. El selector de alineación deja el menú abierto.
- **Teclado** (`menuKeyAction`, en captura en `window` porque el foco sigue en el editor): solo ↑/↓/
  `Enter`/`Esc` sin modificadores son del menú. Cualquier tecla con Alt/Ctrl/⌘ pasa intacta al editor
  y el menú sigue abierto; otra tecla cierra el menú y sigue al editor.
- **Coexistencia con los atajos:** cualquier cambio del documento que no haga el propio menú (un atajo,
  deshacer, una actualización externa) cierra el menú, porque su índice de línea puede haber dejado de
  ser esa línea. Re-apuntarlo exigiría seguir la línea por cada transacción; cerrar nunca deja un menú
  mintiendo.
- **Pistas de atajos:** `menuShortcutHints(mac)` sale de `src/lib/tableShortcuts.ts`, la misma fuente
  que el keymap y Ajustes → Atajos. Solo en entradas que hacen lo mismo que su acorde (un test compara
  el documento resultante menú ↔ acorde): no en duplicar la cabecera, y en el menú de celda las de
  fila/columna solo si la selección cabe en esa fila/columna.
- El menú de celda (clic derecho y toolbar) es corto a propósito, a petición del usuario: la lista
  completa vive en las asas.
- Clic derecho sobre una celda de una CellSelection la conserva (su `mousedown` se para en captura
  antes de que ProseMirror mueva el cursor); en otra celda, el cursor va al punto pulsado, pero solo tras
  saber si la palabra está mal escrita (`.agents/context/editor/spellcheck.md`).

## Atajos de teclado

Solo modo markdown. Acordes en `src/lib/tableShortcuts.ts`; keymap en
`src/components/Editor/TableKeymap.ts` (extensión de comportamiento en `Editor.tsx`).

| Acción | Win/Linux | macOS | Comando / por qué |
|---|---|---|---|
| Mover fila arriba/abajo | `Alt+↑/↓` | `⌥↑/↓` | `moveSelectedRow`; mismo gesto que mover ítems de lista |
| Mover columna izq./der. | `Alt+←/→` | `⌘⌥←/→` | `moveSelectedColumn`; en macOS `⌥←/→` es saltar palabra |
| Insertar fila debajo | `Mod+Enter` | `⌘↩` | `insertRowBelow`; solo se tapa dentro de tablas |
| Insertar columna a la derecha | `Mod+Shift+Enter` | `⌘⇧↩` | `insertColumnRight` |
| Duplicar fila | `Mod+D` | `⌘D` | `duplicateSelectedRow`; la cabecera no se duplica |
| Eliminar fila(s) | `Mod+Shift+Backspace` | `⌘⇧⌫` | `deleteSelectedRows` |
| Eliminar columna(s) | `Alt+Shift+Backspace` | `⌥⇧⌫` | `deleteSelectedColumns`; `Alt` para no chocar con el de filas |

- **Cuándo actúan:** editor editable, selección en una tabla (`selectionInTable`), sin composición IME
  y con el menú `/` cerrado. Fuera de tablas devuelven false: `Mod+Enter` sigue siendo el hard break de
  `LineBreak` y `Alt+↑/↓` sigue siendo `ListItemMove`.
- **Dentro de una tabla el acorde es de la tabla:** en los bordes (primera fila + `Alt+↑`, duplicar la
  cabecera, borrar la única columna, celdas combinadas…) se consume sin hacer nada. Excepción: con el
  cursor en una lista dentro de una celda, `Alt+↑/↓` es siempre de la lista.
- **Con CellSelection:** mover solo si abarca una única fila/columna; insertar tras la última
  seleccionada (en la cabecera → fila 1).
- El cursor se coloca en la misma transacción (`thenSelect`).
- Un paso de deshacer por acorde con `dispatchOwnUndoStep` (§ "Un paso de deshacer propio por acción").
- **`Backspace`/`Delete` (y con `Mod`) con CellSelection vacían las celdas siempre**
  (`clearSelectedCells`), también si están todas seleccionadas: el `deleteTableWhenAllCellsSelected` de
  TipTap borraba la tabla entera. Borrar la tabla sigue en toolbar y menú.
- Sin redefinir: `Tab`/`Shift+Tab` (de TipTap; `Tab` en la última celda añade una fila de cuerpo) y
  `Enter`.
- **Prioridad 150** (> 100 de `LineBreak`, `ListItemMove` y `Table`); un test registra la extensión la
  primera para comprobar que gana por prioridad y no por orden.
- **Choques revisados:** los handlers globales en captura (`App.tsx`, `SectionWindowApp.tsx`) solo miran
  Ctrl/Cmd sin Alt + letras que no son D; el `onKeyDown` de `NoteEditor` solo `Ctrl+Shift+E` y
  `Ctrl+±`; un tablero nunca está en una tabla; el menú de Electron es `null`. Riesgo conocido: en
  Windows `Alt+Shift` solo cambia la distribución de teclado si se suelta sin otra tecla en medio.

## Portapapeles de tablas

Ficheros: `src/lib/tablePaste.ts` (puro) y `src/components/Editor/tableClipboard.ts`
(`handleEditorPaste`, la extensión `TableClipboard` y la normalización).

### Copiar y cortar una CellSelection

El `text/plain` es TSV (`cellsToTsv`); una sola celda → su texto sin comillas. El HTML no cambia
(`data-pm-slice`): pegar en NoteFlow inserta celdas. Va en el `clipboardTextSerializer` del plugin de
`TableClipboard` (prioridad 150, antes que el del core de TipTap); para otra selección devuelve `''` y
sigue el de TipTap. Cortar = el `cut` nativo de ProseMirror (vacía cada celda, las filas quedan).
Decisión: `.agents/decisions/editor-table-clipboard.md`.

### Pegar: orden de `handleEditorPaste`

Es la prop de la vista, así corre antes que el `handlePaste` de prosemirror-tables.

1. Ancestro con `code` → texto tal cual.
2. HTML con `data-pm-slice` (copia de NoteFlow) → dentro de una tabla, celdas en celdas
   (`pasteSliceInTable`, el `handlePaste` de prosemirror-tables reimplementado para normalizar en la
   misma transacción); fuera → nativo.
3. **TSV** (`shouldPasteAsTsv`): texto tabular y HTML vacío, o con una única `<table>` sin formato en
   línea (enlaces, imágenes, negrita, cursiva, subrayado, tachado, código, mark; fuera de hojas de
   cálculo también los estilos en línea equivalentes, que es como marca Google Docs). En hojas de
   cálculo (`isSpreadsheetHtml`) los estilos de celda no cuentan. Fuera de una tabla crea una tabla con
   `tableFromRows` (texto literal, `\n` → hard break); dentro rellena desde la celda activa creciendo
   filas y columnas, y la primera fila pegada son datos.
4. Markdown (`looksLikeMarkdown`, sin HTML rico); dentro de una tabla, una tabla markdown entra como
   celdas.
5. Resto (HTML rico) → nativo, con marcas y con sus fórmulas de texto convertidas
   (`.agents/context/editor/math.md` § "Pegar y copiar"). Dentro de una tabla, celdas en celdas; una tabla rodeada
   solo de bloques vacíos (el `<br />` que pone Google Docs) también, porque `loneTableSlice` los
   descarta antes de `__pastedCells`. Con texto real alrededor, todo entra en la celda del cursor con
   las tablas aplanadas a texto: nada se pierde.

Las transacciones propias llevan `paste: true` pero no `uiEvent: 'paste'`: así las paste rules de
TipTap no convierten `**x**` ni URLs del texto de las celdas en marcas.

### Normalización de tablas pegadas

`normalizedTable` (idempotente: `null` si ya es válida): celdas combinadas expandidas (contenido en la
superior-izquierda), filas irregulares rellenadas, filas vacías fuera, fila 0 = cabecera aunque el HTML
no tuviera `<th>` y el resto celdas, tablas anidadas aplanadas a texto (celdas unidas con ` · `), y
alineación y ancho de cada celda = los de la cabecera de su columna. Los anchos solo existen si el HTML
es de NoteFlow (`data-nf-colw`): copiar y pegar dentro de la app los conserva, lo de fuera llega
automático. Pegando celdas dentro de una tabla, cada celda toma alineación y ancho de su columna
destino.

Dónde se aplica (`TableClipboard`): `transformPastedHTML` quita `<caption>` (si no, ProseMirror lo
sacaba como párrafo y la tabla no entraba como celdas); `transformPasted` normaliza las tablas cerradas
del slice; y `appendTransaction`, tras una transacción con `paste`, normaliza las tablas que toca el
cambio, en el mismo paso de deshacer. Así las filas copiadas pegadas fuera de una tabla quedan con
cabecera. Si solo cambian tipos o atributos, `setNodeMarkup` celda a celda (posiciones y selección
intactas).

### Imagen del rango (Excel/Numbers)

El `onPaste` del wrapper de `Editor.tsx` no inserta la imagen del portapapeles si `isTablePicture(text,
html)` (hay `<table` en el HTML o el texto es TSV): Excel pone además una imagen del rango.

Tests: `tests/lib/tableKeymap.test.ts` y `tests/lib/tableClipboard.test.ts` (TipTap real cableado como
`Editor.tsx` en `tests/helpers/tableEditor.ts`, con `ClipboardEvent` reales), fixtures reales en
`tests/helpers/clipboardFixtures.ts` (Excel, Sheets, tabla web, lista de Word, código de VS Code),
`tests/lib/tablePaste.test.ts` y `tests/lib/tableShortcuts.test.ts`.

## Imágenes en el portapapeles

### Pegar imágenes (`src/lib/imagePaste.ts`)

«Copiar imagen» de un navegador pone la misma imagen dos veces, como `<img>` en el HTML y como fichero
PNG, y salía duplicada. ProseMirror y el `onPaste` del wrapper preguntan los dos a `imagePasteOf`:

- `file`: solo el fichero, que queda dentro de la nota (o en `assets/` de una vinculada) y no depende
  de la web.
- `html`: solo ProseMirror: copia de NoteFlow, celdas con su imagen, una única `<img>` `data:` (salvo en
  una vinculada o en código, donde gana el fichero), o contenido con texto o varias imágenes visibles
  fuera de su app.
- `both`: el HTML no trae imagen que se vea (captura de pantalla, PowerPoint).

Al soltar una imagen tampoco se duplica: ProseMirror deja seleccionada la imagen soltada y la del
fichero la sustituye. El modo texto nunca pega el HTML.

### Copiar una imagen del editor (`src/lib/imageCopy.ts`)

Con la selección en una sola imagen, ProseMirror solo pone HTML y texto, que WhatsApp, Word o Paint no
pegan como imagen. `src/components/Editor/ImageCopy.ts` deja copiar a ProseMirror y luego reescribe el
mismo HTML y texto más el PNG con `navigator.clipboard.write`. Trampa: va por la misma vía renderer →
portapapeles que el evento `copy` y después de él; un IPC a `clipboard.write` del main podría llegar
antes y ser pisado. El HTML conserva `data-pm-slice`, así pegar en NoteFlow toma el nodo, no el PNG. Si
el canvas queda contaminado (imagen de una nota vinculada `nflinked:` o de una web) queda solo la copia
de ProseMirror; el «Copiar imagen» del menú contextual (`webContents.copyImageAt`) sí copia esas. Tests
en `tests/lib/imageCopy.test.ts`.
