# Editor: tablas

- [Editor: tablas (inserción, columnas ajustadas al contenido y ancho de columna)](#editor-tablas-inserción-columnas-ajustadas-al-contenido-y-ancho-de-columna)
- [Editor: operaciones de tabla](#editor-operaciones-de-tabla)
- [Editor: controles de tabla (asas, menús, «+», arrastre)](#editor-controles-de-tabla-asas-menús--arrastre)
- [Editor: teclado y portapapeles de tablas](#editor-teclado-y-portapapeles-de-tablas)

## Editor: tablas (inserción, columnas ajustadas al contenido y ancho de columna)
Pipe-table GFM con cabecera obligatoria en la fila 0, alineación por columna (`:---:`), saltos de
celda como `<br>` y **ancho de columna opcional en el nº de guiones del separador** (formato y puertas en
`note-format.md` "Tablas: ancho de columna"); `Table` de TipTap con `resizable: false`
(`editorExtensions.ts`: sin el redimensionado de prosemirror-tables ni su `TableView`; el ancho se pone
desde la capa de controles, ver "Editor: controles de tabla").
- **Ancho de columna — modelo (`src/lib/tableWidth.ts`, pura; tests en `tests/lib/tableWidth.test.ts` y
  `markdownHtml.test.ts`):** esquema sin cambios: el `colwidth` de las celdas (array `[n]` de
  prosemirror-tables) con **semántica NoteFlow: n = guiones** (10…80), no px; `null` = automática.
  **Invariante:** toda celda de una columna lleva el `colwidth` de su celda de cabecera (lo que se guarda);
  prosemirror-tables trata celdas de una columna con anchos distintos como un problema del `TableMap`
  (`fixTables` las "arregla" y `tableOps` rechaza la tabla como si tuviera celdas combinadas), así que todo
  lo que construye celdas lo respeta. HTML propio: `data-nf-colw="n"` (único origen al parsear: el
  `colwidth="…"` en px de otros editores ProseMirror **ya no se lee**) + `style="--nf-colw: n"` (valor del
  CSS). Lo emiten `mdTableToHtml` (en cada celda de la columna; vistas previas, resumen, solo lectura) y el
  `renderHTML` del atributo en las celdas del editor (`columnWidthAttribute`, fusionado por TipTap con el
  `style` de `textAlign`); `tableElToMd` lo lee de la celda de cabecera. En el esquema `plain` el atributo
  ni se lee ni se escribe. Helpers: `widthFromDashes` (lectura: ≤9 → null, >80 → 80), `clampColumnWidth`
  (comandos/arrastre: redondea y acota a 10…80), `minWidthForHeader` (mínimo del arrastre), `widthOfColwidth`, `widthFromPx`/`pxFromWidth` (1 guion =
  0,5 × font-size).
- **`<table>` sin anchos en px (`NoteTable`, `editorExtensions.ts`):** el `renderHTML` de TipTap ponía
  `style="width: Npx"` en la `<table>` cuando todas las columnas tienen `colwidth` (y `width` en cada
  `<col>`): con guiones como unidad rompía la caja de scroll (`width: max-content`). `NoteTable` siempre
  renderiza como TipTap lo hace **sin** anchos (`min-width` de `cellMinWidth` × columnas en la `<table>` y
  en cada `<col>`), así el HTML de una tabla sin anchos no cambia (y `tableElToMd` ignora el `colgroup`).
- **Opción `columnWidths` de `htmlFromMarkdown`** (`MarkdownHtmlOptions`, por defecto true; siempre off con
  `plain`): false en el pegado de markdown como texto y en el chat. Los **snippets** sí leen anchos
  (`snippetCommands.ts`: los escribe el usuario, se leen como una nota; solo off en el esquema `plain`).
  Ver contextos en `note-format.md`.
- **Insertar (`src/lib/tableInsert.ts`, pura; tests en `tests/lib/tableInsert.test.ts` sobre el esquema
  real):** `insertTableTr(state, size)` = una transacción (un `Ctrl+Z`), siempre con cabecera y
  `rows` **contando** la cabecera; caret en la primera celda de cabecera. `tableInsertPos(selection)`
  decide dónde: `null` = en la selección (mismos pasos que `insertTable` de TipTap: sustituye un
  párrafo vacío o parte el bloque); dentro de una **lista** (un ítem solo admite `paragraph+ list*`,
  ProseMirror partiría la lista) o de una **tabla** (la celda es `block+`: anidaría una tabla que
  `tableElToMd` no sabe escribir) → justo **después de la lista/tabla más externa** (dentro de una cita
  sigue en la cita, que sí se serializa con `> | … |`); con una NodeSelection de bloque (tablero
  kanban) → detrás del nodo en vez de sustituirlo. Mínimo **1 columna** (`TABLE_MIN_COLS`; la
  rejilla del selector arranca en 1×1).
- **Tablas de una columna (`isTableStart` en `markdownHtml.ts`, única función que decide si un par
  cabecera + separador abre tabla; la usan `blockKind` y `containsMarkdownTable` → pegado vía
  `looksLikeMarkdown`).** Separador de 2+ celdas: `TABLE_SEPARATOR_RE`, sin cambios. Separador de
  **una** celda (`TABLE_SEPARATOR_1COL_RE`): `| --- |`, `|---|`, `| :---: |`, `|---`, `--- |`… — con
  **al menos un `|`** (un `---` a secas es HR, nunca separador) y **solo bajo una cabecera de una
  celda** (`splitPipeRow(cabecera).length === 1`, como en GFM: cabecera y separador con el mismo nº
  de celdas), así una línea de prosa con `|` encima de `| --- |` sigue siendo prosa. El serializador
  no cambia: una columna sale `| H |\n| --- |\n| a |`. Hasta 2026-11 el separador exigía dos celdas y
  una tabla que se quedaba en una columna (borrando columnas; `deleteColumn` de prosemirror-tables
  no deja borrar la última) volvía como texto al reabrir. Filas **más anchas que la cabecera**:
  `mdTableToHtml` descarta las celdas sobrantes (como GFM, en cualquier ancho; el editor no las
  escribe nunca, solo pasa con markdown escrito a mano).
- **Separadores cortos (`|-|-|`, `|--|--|`, `| :-: |`).** Como en GFM/GitHub, una celda del separador
  vale con **un guion o más** (en los dos regex, 2+ celdas y una celda). Hasta 2026-11 se exigían ≥ 3 y
  esas tablas (comunes en GitHub y en lo que escriben herramientas/LLMs) se leían como un párrafo con
  `|`. Lo que evita confundir prosa con tabla no es el nº de guiones sino que la línea entera sea solo
  `|`, `:`, `-` y espacios **y tenga al menos un `|`** (`a | b` + `--` o `- -` sigue siendo prosa). Menos
  de 10 guiones es columna automática, así que al guardar se reescriben `---` (con sus `:`).
- **Toolbar:** fuera de una tabla el botón de tabla **inserta** (`TableSizePicker.tsx`, abierto por
  `TableButton.tsx`: rejilla 8×8, mismo patrón que `SnippetsButton` — portal `fixed z-50`, mousedown +
  `preventDefault` para no perder la selección, cierre por clic fuera; teclas en fase de captura en
  `window` porque el foco sigue en el editor: flechas/`Enter`/`Esc`, con `stopPropagation` para que no
  lleguen a ProseMirror); dentro de una tabla abre el menú de la tabla (ver "Editor: controles de
  tabla"), que incluye *Delete table*. **Slash:** `/table` (keywords sin traducir
  `TABLE_SLASH_KEYWORDS` = `table`/`tabla`/`grid`) inserta 3×3; solo se ofrece donde
  `canInsertTableHere` (fuera de listas y tablas); también en notas vinculadas (es markdown estándar).
- **CSS del ancho (`index.css` § Tables, tras el `th`):** `td[data-nf-colw]`/`th[data-nf-colw]` →
  `width = min-width = var(--nf-colw) × 0.5em` (en el `th`, que va a `0.8em`, × `0.625em`, para que ambas
  filas midan lo mismo), `max-width: none` (sin el 22em/27.5em de las automáticas), `box-sizing:
  border-box`. Como en cualquier tabla, la columna mide máx(`width`, min-content de sus celdas): el `td`
  lleva `overflow-wrap: anywhere` (su min-content es un carácter: un texto largo nunca ensancha la columna)
  y el `th` `overflow-wrap: normal` (su min-content es su palabra más larga: **la cabecera nunca se parte
  letra a letra**). Resultado: máx(n guiones, palabra más larga de la cabecera). Hasta el 2026-11-16 el
  mínimo era 6 guiones con `max-width` y `anywhere` también en el `th`, y una columna «Seats» a 3em dejaba
  «SE / AT / S». Medido en Chromium (Electron): la celda mide exactamente n × 0,5 × font-size (también 80 =
  40em y en las tarjetas del resumen, `.note-grid-body`, 10px), un cuerpo con una palabra larga no la
  ensancha, y una cabecera con una palabra más ancha que n mide su min-content (a 0,01px de
  `headerMinContentPx`). Caso residual aceptado: cabecera renombrada luego con una palabra más larga, o
  ancho escrito a mano → se ve más ancha que lo guardado, sin cortes. Igual con una **imagen en línea** en
  una celda más ancha que la columna: su min-content la ensancha por encima de lo guardado (el markdown no
  cambia). Las cabeceras **vacías** se quedan vacías: el placeholder «Column» (un `::before` en inglés fijo,
  de cuando la cabecera era una barra gris) se quitó el 2026-11-18. El par `data-nf-colw-live` /
  `--nf-colw-live` (vista previa del arrastre) va después y gana al ancho propio.
- **CSS (`index.css` § Tables):** sin `div.tableWrapper` (TipTap solo lo crea con `resizable: true`
  vía `TableView`; `renderWrapper` cambiaría la salida de `getHTML()`), el propio `<table>` es
  `display: block; width: max-content; max-width: 100%; overflow-x: auto` (la caja de scroll) y el
  **`<tbody>` es la caja de tabla** (`display: table; width: max-content`): TipTap pone todas las filas
  (cabecera incluida) en el `<tbody>` (antes va un `<colgroup>` que queda en su propia caja anónima,
  sin alto) y el parser HTML lo añade al HTML estático del chat y las previews. Columnas sin ancho: al del
  contenido entre `min-width: 5em` y `max-width: 22em` de las celdas (28em hasta el 2026-11-17; `overflow-wrap: break-word`;
  Chromium respeta ambos en celdas); si no cabe, **conserva esos anchos y hace scroll horizontal**.
  Hasta 2026-11 las filas iban en la caja de tabla anónima del `<table>` en bloque, que hace
  shrink-to-fit al ancho disponible: estrechaba las columnas hasta el mínimo antes de hacer scroll
  ("Known / issues" en dos líneas, filas altas). Mismas reglas en chat (`.chat-md`), previews
  (`.note-preview`) y stickies; en las tarjetas del resumen (`.note-grid-body`, sin puntero ni scroll)
  el `<tbody>` vuelve a `table-row-group` (las columnas automáticas se estrechan para enseñar más; las de
  ancho lo conservan) y la tabla se recorta (`overflow: hidden`). **Aspecto** (prototipo aprobado: cabecera "Etiqueta"): `th` en
  `--text-muted`, `0.8em`, `600`, mayúsculas con `letter-spacing: 0.07em`, sin fondo (fuera el
  `--bg-2` + `--cyan` y el cebreado de filas de antes); sus `min/max-width` van en `6.25em/27.5em`
  (= 5em/22em ÷ 0.8) para que la columna mida igual que con celdas del cuerpo; en el chat el `th` va a
  9px enteros (regla de px enteros del chat). **Celda activa:** el DOM no marca dónde está un cursor
  de texto (prosemirror-tables solo marca `.selectedCell` en una CellSelection; `:focus-within` no
  sirve porque el foco es la raíz contenteditable), así que `Editor/ActiveTableCell.ts` (extensión de
  comportamiento registrada en `Editor.tsx`, no en el esquema) pone una decoración de nodo
  `nf-active-cell` en la celda que contiene toda la selección (`activeCellRange` en
  `src/lib/tableActiveCell.ts`, test en `tests/lib/tableActiveCell.test.ts`; nada en una CellSelection,
  entre celdas o fuera de tablas) y el CSS la contornea (`inset 1.5px` de `--accent`) solo con
  `.ProseMirror-focused`. **Rango (`.selectedCell`):** tinte `--accent / 0.13` + un único contorno de
  `1.5px` alrededor del rectángulo, sin plugin: como una CellSelection es siempre rectangular (sin
  celdas combinadas en markdown), una celda está en un borde si el vecino de ese lado no está
  seleccionado (`:has()` sin anidar), y cada borde activa una sombra `inset` vía variables
  `--nf-sel-t/r/b/l`. El `::selection` transparente de `.ProseMirror-hideselection` se refuerza
  con la especificidad del editor **solo dentro de `table`** (la regla que inyecta TipTap perdía por
  especificidad contra el `::selection` propio y dejaba un resaltado de texto suelto dentro del
  rango; se acota a tablas porque toda NodeSelection pone esa clase y los pills de relación entre
  secciones dependen de ese tinte para verse seleccionados). **Readable:** `.ProseMirror > table` lleva
  `min-width: min(--readable-col, 100%)` + márgenes `auto`: una tabla estrecha queda en el borde
  izquierdo de la columna; una ancha crece centrada hacia los márgenes. Ese `min-width` va con
  `!important` para ganar al `min-width` inline que escribe `renderHTML` de TipTap (cellMinWidth × columnas).

## Editor: operaciones de tabla

Los comandos que usan **todos** los controles de tabla (asas, menús, «+», arrastre, clic derecho y el
botón de la toolbar: ver "Editor: controles de tabla"; los comandos de tabla de TipTap/prosemirror-tables
ya no se usan desde la UI).
Los atajos de teclado y el portapapeles también: ver «Editor: teclado y portapapeles de tablas». Dos capas:

- **`src/components/Editor/tableOps.ts`** — comandos estilo ProseMirror `(state, dispatch?) => boolean`
  (testeables sin vista). Sin `dispatch` solo responden si se pueden ejecutar (habilitar menús); con
  él despachan **una sola transacción** (un Ctrl+Z). `runTableCommand(editor, cmd)` /
  `canRunTableCommand(editor, cmd)` los adaptan a un `Editor` de TipTap (false si es de solo lectura;
  tras ejecutar, devuelve el foco). Exports: `selectRow`, `selectColumn` (CellSelection), `moveRow`,
  `moveColumn`, `duplicateRow`, `duplicateColumn`, `insertRowAt`, `insertColumnAt`,
  `sortRowsByColumn`, `alignColumn`, `clearRow`, `clearColumn`, `clearSelectedCells`, `deleteRow`,
  `deleteColumn`, `deleteSelectedRows`, `deleteSelectedColumns`, `deleteTable`, `setColumnWidth`,
  `focusCell` (cursor al inicio de una celda, solo selección); lectura: `getTableInfo`, `getTableData`,
  `getColumnWidths` (ancho de cada columna en guiones, de la cabecera; null = automática), `getSelectedCellsData`
  (texto + alineación por columna), `getCellSelectionRect` (rectángulo de una CellSelection de esa
  tabla), `getSelectionCell` (celda del cursor o cabeza de la CellSelection + `tablePos`), `findTablePos`
  (tabla más interna alrededor de la selección, **también con celdas combinadas**) y `cellText`;
  `MIN_TABLE_COLUMNS`. `tableActionCommand(action, target)` traduce una acción de menú
  (`TableAction` de `lib/tableControls.ts`) a su comando; `insertNewTable(editor, size)` inserta (toolbar
  y `/table`; antes vivía en `tableCommands.ts`, eliminado junto con `tableUtils.ts`).
  - **Qué tabla:** los comandos con índices actúan sobre `{ tablePos }` (posición justo antes del nodo
    tabla, pensado para asas pintadas sobre una tabla concreta) o, por defecto, sobre la tabla **más
    interna** alrededor de la selección. Los `…Selected…` actúan siempre sobre
    la selección: una `CellSelection` o la celda del cursor.
  - **Invariantes:** fila 0 = cabecera (`tableHeader`), fija y obligatoria; resto = `tableCell`. Los
    comandos estructurales **reconstruyen las filas** de la tabla en una transacción y normalizan los
    tipos de celda a ese invariante (una tabla HTML pegada cuya fila 0 no era cabecera la gana al
    primer cambio). Alineación y **ancho** son por columna: toda celda lleva los de su cabecera (ver
    "Editor: tablas"; una columna con anchos distintos es un problema del `TableMap` y la tabla se
    rechazaría). Tablas con celdas combinadas (solo vía HTML pegado): todos los comandos → false.
  - **Selección resultante:** sigue a sus celdas (mover, ordenar, insertar y duplicar no la sacan de
    la celda en la que estaba; con contenido idéntico conserva el offset). Una `CellSelection` pasa a
    ser el rectángulo que envuelve **todas** sus celdas mapeadas (no solo las esquinas): una
    fila/columna entera sigue entera tras ordenar o mover, y una fila/columna insertada o duplicada
    dentro de la selección se suma a ella. **Nunca crece sobre celdas no seleccionadas:** si ese
    rectángulo incluiría el destino de alguna celda que no estaba seleccionada (dos filas
    seleccionadas que un orden o un `moveRow` separan), la selección pasa a **cursor al inicio de la
    celda donde acabó el cabezal** — así un "eliminar filas" posterior no borra filas ajenas. Una
    celda vaciada → cursor al inicio de la celda. Si las celdas desaparecen (eliminar) →
    cursor al inicio de la celda que ocupa su lugar (o la última fila/columna), misma columna/fila.
    Una selección fuera de la tabla se mapea con la transacción.
  - **Decisiones:** mover fila solo entre filas de cuerpo (`from`/`to` ≥ 1, `to` = índice final);
    `from === to` o fuera de rango → false. Al mover/duplicar una columna su alineación y su ancho viajan
    con ella (cada celda lleva `textAlign` y `colwidth`). Duplicar fila → copia debajo (la cabecera
    duplicada es una fila de cuerpo con el mismo contenido y atributos); duplicar columna → copia a la
    derecha. Insertar fila en `1…filas` (en 0 → false); sus celdas heredan la alineación y el ancho de la
    **celda de cabecera** de su columna. Insertar columna en `0…columnas`: sin alineación ni ancho (`null`)
    hasta que el usuario los ponga. La fila que añade `Tab` en la última celda (`addRowAfter` de
    prosemirror-tables, sin atributos) recibe el ancho de su columna del `fixTables` de prosemirror-tables
    en la misma transacción (test en `tableOps.test.ts`; la alineación, como antes, no).
    **`setColumnWidth(col, width | null, target?)`**: `colwidth` en todas las celdas de la columna, una
    transacción con `setNodeMarkup` (conserva la selección, también una CellSelection); el ancho se
    redondea y acota a 10…80 (`clampColumnWidth`); ya en ese valor → true sin transacción; no numérico o
    índice fuera de rango → false.
    Ordenar: solo filas de cuerpo, posible con ≥ 2; ya ordenado → true sin transacción. Vaciar
    fila/columna/selección: cada celda queda con un párrafo vacío y sus atributos; nada que vaciar →
    true sin transacción. La cabecera se vacía con `clearRow(0)` o una selección; **`clearColumn` deja
    intacta su celda de cabecera** (el nombre de la columna: "Vaciar columna" vacía sus datos) y es
    false sin filas de cuerpo. Alinear columna (`alignColumn`): `textAlign` en todas sus celdas (se
    guarda el de la cabecera), conserva la selección, ya alineada → true sin transacción. Eliminar por
    índice: `deleteRow(i)` solo filas de cuerpo (`i` ≥ 1), `deleteColumn(i)` nunca la última; la
    selección que estaba en la línea borrada va al inicio de la primera celda de la fila / la celda de
    cabecera de la columna que ocupa su lugar. `deleteTable` borra el nodo entero (con celdas combinadas
    también), cursor en la posición válida más cercana; si era el único bloque queda un párrafo vacío.
    Eliminar filas: si la selección incluye
    la cabecera se eliminan **solo las de cuerpo**; si solo cubre la cabecera → false; eliminar todas
    las de cuerpo está permitido (tabla solo-cabecera, válida en markdown). Eliminar columnas: false si
    quedarían menos de **`MIN_TABLE_COLUMNS` = 1**, es decir, si la selección cubre **todas** las
    columnas: el límite solo existe para no dejar la tabla sin columnas. Bajar hasta **1 columna** está
    permitido porque una tabla pipe de una columna se relee como tabla (`isTableStart`, ver «Tablas de
    una columna» más abajo).
- **`src/lib/tableData.ts`** — funciones puras sobre `string[][]` (sin ProseMirror):
  - `parseCellNumber`: signo opcional (`+`, `-`, `−`) y **un** separador decimal `.` o `,`
    (`3,5`, `-.5`); sin separadores de miles, exponentes, espacios, `%` ni moneda. El punto siempre es
    decimal; la coma también **salvo la forma `1,234`** (1-3 cifras sin 0 inicial + coma + 3 cifras),
    que en inglés son miles → no es número (conservador: mejor texto que un valor mal leído).
    `isNumericColumn`: ≥ 1 celda no vacía y todas las no vacías numéricas.
  - `sortOrder(values, dir, locale?)` → permutación: numérico si `isNumericColumn`, si no
    `Intl.Collator(locale, { numeric: true, sensitivity: 'accent' })` (sin mayúsculas, con acentos;
    "item 2" < "item 10"). Vacías siempre al final (también en desc). Estable en ambos sentidos: los
    empates conservan el orden original (desc **no** es el reverse de asc). El comando usa el texto de
    la celda (`cellText`: bloques y hard breaks unidos con `\n`).
  - `summarizeCells(rows)` → `{ count, filled, numeric, sum, average, min, max, decimals }`;
    `sum`/`average`/`min`/`max` null sin números; la suma se redondea a los decimales máximos de las
    entradas (0.1 + 0.2 = 0.3), que van en `decimals` (para mostrarlos). `formatCellNumber(n, lang,
    maxDec, minDec?)`: `es` → es-ES (coma decimal; es-ES no agrupa números de 4 cifras: `1234,5`,
    `12.345`), resto → en-US (`1,234.5`); nunca `-0` (formateadores cacheados, como `versionHistory`).
  - `cellsToMarkdown(rows, aligns?)`: tabla pipe como la escribe `tableElToMd` (fila 0 = cabecera,
    `|` → `\|`, saltos → `<br>`, vacía → espacio, filas irregulares rellenadas). El texto va tal cual,
    así que markdown dentro (`**x**`) vuelve a ser markdown. Con 1 columna sale `| a |\n| --- |`, que
    NoteFlow también lee como tabla (`isTableStart`).
  - `cellsToTsv(rows)`: tabuladores y `\n`; una celda con tab, salto o `"` va entre comillas estilo
    Excel (comillas internas duplicadas).
  - `parseDelimited(text, delimiter?)`: RFC 4180 (comillas, `""`, saltos entrecomillados, CRLF/CR/LF →
    `\n`, líneas en blanco finales fuera, en medio se conservan como fila vacía). Tolerante: texto tras
    la comilla de cierre se queda en el campo; una comilla de apertura sin cierre es literal. Filas
    irregulares **rellenadas** con `''` hasta la más ancha. Delimitador por defecto `detectDelimiter`
    (tab si la primera fila tiene alguno; si no `;` si hay más que comas; si no `,`).
  - `looksLikeTabularText(text)`: detector **solo de TSV** (rango de hoja de cálculo): ≥ 2 filas,
    ≥ 2 columnas, todas las filas con el mismo nº de celdas, ninguna columna enteramente vacía (el
    código indentado con tabs tiene la primera vacía), la primera columna no son todo marcadores de
    lista (listas copiadas de Word: `1.⇥Texto`, `•⇥Texto`) y no es una tabla pipe
    (`containsMarkdownTable`). El detector **nunca** da true con CSV (la prosa con comas/`;` es
    demasiado común): leer texto pegado como CSV es decisión explícita del llamador vía
    `parseDelimited` (que entonces detecta `,`/`;`, o recibe el delimitador). El conteo de
    `detectDelimiter` usa las mismas reglas de comillas que el parser (una `"` solo abre campo al
    inicio: `55"` es texto).
- Tests: `tests/lib/tableOps.test.ts` (esquema real + `load`/`save` del harness de round-trip, entorno
  happy-dom: markdown resultante, round-trip sin pérdida, una transacción = un `undo`, invariante de
  cabecera, selección válida, rechazos y consulta sin `dispatch`) y `tests/lib/tableData.test.ts`.

## Editor: controles de tabla (asas, menús, «+», arrastre)

UI de las tablas sobre los comandos de "Editor: operaciones de tabla" (prototipo aprobado 2026-11:
asas "pestaña en el borde", «+» "al acercarse"). **Formato y esquema intactos**: sin NodeView de tabla,
sin clases en el DOM de ProseMirror (un cambio de atributo en una celda dispara su relectura del DOM),
cabecera fija en la fila 0. Toda acción es **un paso de deshacer propio** (seleccionar una línea o poner
el cursor es solo selección, sin paso). Una transacción por comando no basta: prosemirror-history
**fusiona** transacciones adyacentes a menos de 500 ms (`newGroupDelay`) y reconstruir la tabla siempre es
adyacente a la última edición en ella (doble clic en «+» = dos filas que volvían con un solo Ctrl+Z;
escribir en una celda y pulsar una acción enseguida, igual). Por eso todo lo que cambia el documento desde
los controles (menús de asa, clic derecho, toolbar, «+», soltar un arrastre) pasa por
`runControlCommand` (`tableMenus.ts`, vía `runTableAction`) → `dispatchOwnUndoStep` (`tableOps.ts`,
el mismo helper que usan los atajos de `TableKeymap.ts`): marca la transacción con `closeHistory` y
despacha justo después un `closeHistory(view.state.tr)` vacío (`addToHistory: false`; el plugin aplica
esa meta antes de su salida temprana "sin pasos"), así lo siguiente también abre grupo.
**`runTableCommand` no lo hace** (conserva la agrupación por defecto). Test con el plugin real en
`tests/lib/tableControls.test.ts`. Insertar una tabla nueva (selector N×M / `/table`) no pasa por aquí.

- **Piezas:** `components/Editor/TableControls.tsx` (capa única por editor: asas, «+», arrastre, menú de
  asa), `TableMenu.tsx` (el menú común) + `tableMenus.ts` (entradas sobre el editor vivo:
  `tableMenuEntries`, `runTableAction`), `TableContextMenu.tsx` (clic derecho), `TableButton.tsx`
  (botón de la toolbar) + `TableSizePicker.tsx` (solo el panel N×M), `tableDom.ts` (DOM ↔ posición y
  medidas). **Lógica pura** en `src/lib/tableControls.ts` (tests en `tests/lib/tableControls.test.ts`,
  los de menús con el esquema real): geometría (`visibleBody`, `hoverZone`, `hotLines`, `nearEdges`,
  `columnHandleSpan`/`rowHandleSpan`, `plusBars`, `resizeGrips`/`nearGrip`), destino del arrastre (`columnDropTarget`,
  `rowDropTarget`, `gapPosition`), `placeMenu`, y menús (`columnMenu`, `rowMenu`, `cellMenu`,
  `focusableItems`, `stepFocus`, `columnName`/`rowName`). Los menús reciben `can(action)` =
  `canRunTableCommand(tableActionCommand(action, { tablePos }))`: **el habilitado lo deciden los
  comandos**, la lib solo añade el motivo (`title`) cuando sale deshabilitado.
- **Montaje:** `Editor.tsx` monta `TableControls` en el contenedor `relative` que envuelve el scroller
  (junto al TOC) y `TableContextMenu`, ambos solo si `!readOnly` (y comprueban `editor.isEditable`). Por
  tanto **sí en stickies** (sin toolbar: asas, «+» y clic derecho son su única vía) y **sí en notas
  vinculadas** (esquema `plain` con las mismas tablas: todo es GFM estándar, pipe + alineación) **salvo
  el ancho de columna**: `TableControls` recibe `columnWidths={!plain}` y en `plain` no hay franjas de
  redimensionado ni *Reset width* (el ancho es sintaxis propia de NoteFlow); nada en vinculadas de solo
  lectura, ni en previews/resumen/chat (no usan `Editor`).
- **Capa (`.nf-table-controls`):** `absolute`, del tamaño de la caja visible del scroller (`clientWidth/
  Height`, sin la barra de scroll), `overflow: hidden`, `pointer-events: none` salvo asas/«+» visibles y
  las franjas de redimensionar (solo existen con el puntero sobre la tabla);
  `z-index: 5` (debajo del TOC, `z-10`). **Tabla activa:** la del arrastre o la del menú de asa abierto;
  si no, la que está bajo el puntero **incluidos sus gutters** (`hoverZone`: el borde de asas y la franja
  de las «+», para que pasar de la tabla al asa no la oculte; por abajo, nunca más allá de `roomBottom`:
  la primera línea del bloque siguiente no cuenta como la tabla); si no, la que contiene la selección.
  Tablas con celdas combinadas (HTML pegado): sin asas (los comandos las rechazan); su clic derecho solo
  ofrece *Delete table*. **Medidas** sobre celdas y `<tbody>` (sin `div.tableWrapper` la `<table>` es la
  caja de scroll horizontal): columnas = celdas de la fila 0, filas = `tr`, `body` = `<tbody>`,
  `view` = `<table>`; lo visible de las filas es `body ∩ view` en horizontal. Recalcula en un rAF con
  `pointermove`, `scroll` en captura sobre el contenedor (scroll del editor **y** scroll horizontal de
  cada tabla), `ResizeObserver` (scroller y `view.dom`), `resize` y cada transacción del editor.
  **DOM ↔ documento:** `tablePosOfDom` (`posAtDOM` + verificación con `nodeDOM`, con barrido de respaldo)
  y `tableDomAt` (`nodeDOM`); el `tablePos` se **resuelve de nuevo en cada acción**.
- **Asas** (`.nf-table-handle-col[data-col=i]` / `.nf-table-handle-row[data-row=i]`, `<button>`): pestaña
  de 7px sobre el borde superior de la columna / izquierdo de la fila (inset 10px / 6px de los extremos),
  que crece a 15px y muestra el grip al pasar; posición en px + `--edge` (borde de las filas) para que el
  crecimiento sea CSS. **La posición no se anima** (`left`/`top` y el largo, sin transición: las asas
  siguen a las celdas al instante con scroll, resize o ediciones); solo el crecer (un `translate` desde
  `--edge` + el grosor), la opacidad y los colores. Los menús de asa se anclan en el rect **calculado**
  del asa crecida (`handleAnchor`, `HANDLE_GROWN`/`HANDLE_GROWN_OFFSET`), no en su rect del DOM, que
  podía estar a media transición y abría el menú desplazado encima de su propia asa. Solo se ven las de la **columna y fila bajo el puntero** (`.is-hot`, cada eje por
  separado: sobre un asa de columna solo esa columna) y la de la línea **seleccionada** en acento
  (`.is-on`: la arrastrada; si no, la del menú de asa abierto; si no, la columna/fila entera que cubre la
  selección). Arrastre y menú se leen del estado en el render (no del layout medido en un rAF), para que
  el acento cambie en el mismo render al abrir otro menú. Las de columnas
  desplazadas fuera de la `<table>` se recortan a su rect visible (y desaparecen si quedan < 6px); las
  de fila van en el borde izquierdo **visible** de la tabla. Clic = `selectColumn`/`selectRow` (sin
  `scrollIntoView`: la cabeza de una columna alta puede quedar muy abajo) + su menú; clic en la misma asa
  con el menú abierto lo cierra. La cabecera lleva candado y no se arrastra (solo abre su menú). Rueda
  sobre asas/«+» → se reenvía al scroller (están fuera de él).
- **Barras «+»** (`.nf-table-plus-col` / `.nf-table-plus-row`, visibles con `.is-shown`; puede faltar la
  que no tiene sitio): a todo lo alto / ancho visible; aparecen con el puntero a < 56px del borde
  derecho o < 28px del inferior (`nearEdges`). Clic = `insertColumnAt(columnas)` / `insertRowAt(filas)` +
  cursor en la primera celda nueva. **Regla: solo en sitio que es de la tabla**, nunca encima de otro
  contenido (una barra encima de la primera línea del párrafo siguiente se comía el clic que debía poner
  el cursor). `plusBars` (`fitBar`): hasta 18px de grueso y 5px de separación, **encogidas** a lo que
  quepa con ≥ 1px libre a cada lado; < `MIN_PLUS_SIZE` (8px) → sin barra (añadir sigue en los menús).
  - **Fila:** en la franja `[max(fondo de las filas, fondo de la <table>), roomBottom]` — debajo de la
    barra de scroll horizontal propia de la tabla (no la tapa) y dentro de su **margen inferior medido**:
    `roomBottom` = fondo de la `<table>` + su `margin-bottom` calculado, recortado al `top` del siguiente
    hermano (`measureTable`). Para que quepa entera, el editor editable reserva ese margen **siempre**
    (`.prose-editor .ProseMirror[contenteditable="true"] table { margin-bottom: 1.75rem }`, 0.75rem en el
    resto: chat, previews, solo lectura) — permanente, así no hay saltos de layout al pasar el ratón:
    28px → barra de 18 a 5px; con barra de scroll (6px) → 18px a 3px. 1.75rem (no 1.5) para que la
    pastilla de resumen (20px, abajo) quepa también bajo la barra de scroll de una tabla ancha. Con la
    pastilla visible, la barra de fila **solo ocupa el ancho a la derecha de la pastilla** (desde su borde
    + `PILL_BAR_GAP` 6px hasta el borde derecho visible de las filas) y no se dibuja si quedan menos de
    `MIN_ROW_BAR_WIDTH` (32px): las dos nunca se pisan.
  - **Columna:** a la derecha de las filas visibles, hasta `rightLimit` = borde derecho del
    `.ProseMirror` (su padding derecho) recortado al borde visible del scroller. **Nunca encima de las
    celdas**: una tabla ancha que llena el editor la lleva en el padding (24px en el editor → completa; 12px
    en una sticky → 10px), o sin barra si no hay 8px. Hasta 2026-11 se deslizaba sobre la última columna
    visible y robaba los clics de esas celdas. Con el TOC visible el padding derecho es su reserva
    (44px); el TOC (`z-10`) queda por encima de la capa (`z-5`).
  - Tests: `tests/lib/tableControls.test.ts` fija que la barra de fila nunca corta el rect del bloque
    siguiente y queda dentro de la franja, y que la de columna nunca empieza antes del borde de las filas.
- **Pastilla de resumen** (`.nf-table-pill`, prototipo variante "B · Bajo la tabla"): con una
  `CellSelection` de **2+ celdas** (rango, fila o columna entera, por asas o Shift/arrastre) en el editor
  editable; oculta durante un arrastre de asa y en tablas con celdas combinadas (solo vía HTML pegado:
  `getSelectedCellsData` devuelve null). Va bajo **la tabla de la selección** (aunque el puntero
  esté sobre otra), en la misma franja inferior que la barra «+» de fila (`pillBox`: `[max(fondo de las
  filas, fondo de la <table>), roomBottom]`, mismo `PLUS_GAP`), alineada con el borde izquierdo visible
  de las filas (como el prototipo: su `margin-left` de 24px compensaba el padding de su envoltorio), una
  línea, `PILL_HEIGHT` 20px; puede pasar del ancho de una tabla estrecha hasta `rightLimit` (en esa
  franja no hay otro contenido) y si aun así no cabe se recorta. **Si la franja no tiene 22px** (20 +
  1px a cada lado; p. ej. un margen de otro tamaño) **no se dibuja**: es solo una lectura, no se pierde
  nada. `pointer-events: none` (nunca se come un clic), `role="status"` + `aria-live="polite"`, sin
  copiar al pulsar (el prototipo no lo tiene). Sigue scroll/resize/ediciones como las asas (mismo
  `compute()` en rAF, sin transiciones de posición); su ancho se mide con un `ResizeObserver` para
  recortar la barra «+». Contenido (`pillParts`, partes `.nf-table-pill-part[data-part=…]`, valor en
  `<b>`): con números `sum` (Sum), y con 2+ también `average` (Average, hasta 2 decimales), `min`, `max`
  (los decimales máximos de las entradas), luego `counts` ("N numbers · M cells"); sin números `cells`
  ("M cells") y `filled` ("K with text"); números en el idioma de la UI (`formatCellNumber`).
  **Regla de la cabecera** (`selectionStats`, testeada): la fila de cabecera **nunca se suma**; si la
  selección empieza en la cabecera y sigue en el cuerpo (columna entera, rango desde arriba) la fila 0
  se **excluye** también de los recuentos; solo una selección de solo cabecera (2+ celdas) la cuenta,
  como celdas / con texto, nunca como números. Se calcula con `getSelectedCellsData` + `summarizeCells`.
- **Redimensionar columna (franjas `.nf-table-resize[data-col=i]`, `role="separator"`):** con
  `columnWidths`, en la tabla bajo el puntero (o la que se está redimensionando), nunca durante un
  arrastre de reordenar ni con un menú de asa abierto. Una franja invisible de `RESIZE_GRIP` (8px)
  centrada en el **borde derecho** de cada columna, a lo alto de las filas visibles (`resizeGrips`):
  recortada a la parte visible de la `<table>` con scroll horizontal (un borde fuera de la vista no tiene
  franja), a la izquierda nunca sobre las asas de fila (borde visible + parte crecida del asa), y a la
  derecha nunca sobre la barra «+» de columna (hasta su `left`, o `PLUS_GAP` sin barra, y `rightLimit`);
  las asas de columna van 10px hacia dentro, así que los 4px de cada lado no las tocan; bajo las filas
  (pastilla, «+» de fila) no llega. Cursor `col-resize`; su `::after` es una línea de acento de 2px en el
  borde (`--line`): tenue con el puntero a ≤ `RESIZE_NEAR` (12px) del borde (`.is-near`, `nearGrip`),
  entera con hover o al arrastrar (`.is-on`); `title` "Drag to resize · double-click to fit content".
  Pierde un clic en los 4px junto al borde de cada celda (para poner el cursor ahí, clic un poco más
  dentro): mismo compromiso que cualquier tirador de columna.
  - **Arrastre** (pointer events, como el de reordenar; `mousedown` y `dragstart` con `preventDefault`):
    umbral `DRAG_THRESHOLD` en x; ancho de partida = el **medido** en pantalla (≥ el guardado en guiones:
    una cabecera con una palabra más larga lo ensancha); el nuevo ancho = `widthFromPx(partida + dx,
    font-size de la tabla)`, a pasos de **1 guion**, hasta 80 y **nunca por debajo de la palabra más larga
    de la cabecera** (`minWidthForHeader` sobre `headerMinContentPx` de `tableDom.ts`: un `Range` por
    palabra —también a través de marcas— + padding + medio borde a cada lado, sin tocar la celda; redondeado
    hacia arriba, mínimo 10), así lo que se ve al soltar es exactamente lo que se guarda. **En vivo por decoración** (`Editor/TableColumnResize.ts`, extensión de comportamiento
    registrada en `Editor.tsx`, patrón de `ActiveTableCell.ts`): estado de plugin
    `{ tablePos, col, width } | null` cambiado con transacciones **solo-meta** (`setColumnResizePreview`,
    `addToHistory: false`: ni documento, ni guardado, ni historial) que pone `data-nf-colw-live` /
    `--nf-colw-live` en las celdas de la columna (sigue a su tabla con el mapping; se descarta si la tabla
    desaparece). **Nombres propios, no `data-nf-colw`:** al quitar una decoración ProseMirror borra los
    atributos y propiedades de estilo que puso, y con los mismos nombres se llevaba el ancho real de la
    celda tras un arrastre cancelado. Al soltar: se quita la vista previa y, si el ancho cambió, **una**
    transacción `setColumnWidth` vía `runControlCommand` (paso de deshacer propio). `Esc` cancela, y también
    un `pointermove` con el botón ya suelto (`buttons & 1` = 0: se perdió el `pointerup` al soltar fuera de
    la ventana o al cambiar de ventana; sin esto seguiría redimensionando hasta el siguiente clic); clic sin
    mover = nada; el clic posterior a un arrastre se traga. Durante el arrastre: `body.nf-table-resizing`
    (cursor en toda la ventana), la capa lleva `.is-resizing` (asas, «+» y las otras franjas ocultas o
    inertes: el navegador deja una franja vecina en `:hover` si se desliza bajo un puntero quieto).
  - **Doble clic** en la franja = `setColumnWidth(col, null)` (un paso; si ya es automática, nada).
  - Comprobado en la app real (Electron oculto con eventos de entrada sintéticos): ancho en vivo, guardado
    en guiones al soltar, un `Ctrl+Z`, `Esc`, clic sin mover, doble clic y el menú.
- **Arrastre** (pointer events + `pointerDrag.ts`, como el kanban): umbral `DRAG_THRESHOLD`; al empezar
  se selecciona la línea (así, tras soltar, `moveRow`/`moveColumn` la deja **seleccionada** en su sitio
  nuevo). Ghost portalado a `<body>` (`.nf-table-ghost`, `transform` sin re-render) con la etiqueta
  (cabecera de la columna o primera celda no vacía de la fila; "Column N"/"Row N"). En la capa:
  `.nf-table-drop-line` en el hueco más cercano, `.nf-table-drag-source` atenúa la línea origen (caja
  encima, no clase en la celda). Soltar en sus propios huecos = no-op sin indicador. Fila sobre la
  cabecera: **bloqueado** (sin línea, `.nf-table-no-drop` raya la fila 0 y el ghost pasa a
  `.is-blocked` con "The header is fixed"); soltar ahí no hace nada. `Esc` cancela; el clic posterior
  se traga (`swallowNextClick`). Bucle rAF: auto-scroll horizontal de la propia `<table>` (columnas) y
  vertical del scroller (`verticalScroller` + `edgeScrollVertical`), y nuevo hit-test.
- **Menús (`TableMenu`, `.nf-table-menu`, `role="menu"`, entradas `[data-entry=<id>]`):** portal
  `fixed z-50` con el fondo de popover de `TableSizePicker`/`SnippetsButton`; **nunca más alto que la
  ventana** (`max-height: calc(100vh - 16px)`, scroll dentro: una sticky abre a 300×300 y el menú de
  celda mide ~460px) y `placeMenu` coloca con esa altura recortada (`menuMaxHeight`), así el final
  (Sort, Clear N cells, Delete table) nunca queda fuera; `placeMenu`: el de columna
  bajo el asa (encima si no cabe), el de fila a su derecha (a la izquierda si no cabe), el de clic
  derecho en el puntero, el de la toolbar bajo el botón; siempre dentro de la ventana (8px). Las entradas
  se **reconstruyen en cada transacción**; el selector de alineación (`.nf-table-menu-seg`) deja el menú
  abierto y marca la activa (`null` se muestra como izquierda y pulsarla no cambia nada). Imposibles =
  **deshabilitadas, no ocultas** (`aria-disabled`, no `disabled`, para que el `title` con el motivo se
  vea). Teclado en captura en `window` (el foco sigue en el editor), decidido por `menuKeyAction`
  (puro, testeado): solo ↑/↓/`Enter`/`Esc` **sin** Alt/Ctrl/⌘/Shift son del menú (↑/↓ recorren las
  habilitadas, `Enter` ejecuta —sin foco: cierra—, `Esc` cierra; no llegan a ProseMirror). Cualquier tecla
  con **Alt/Ctrl/⌘** (los atajos de tabla, deshacer, copiar…) pasa **intacta** al editor y el menú
  sigue abierto; otra tecla (escribir, `Tab`, Shift+flechas) cierra el menú y sigue al editor.
  **Coexistencia con los atajos (decisión: cerrar, no re-apuntar):** un atajo pulsado con un menú abierto
  actúa con normalidad sobre la selección (la línea que el menú seleccionó); **cualquier cambio del
  documento que no haga el propio menú** (el atajo, deshacer, una actualización externa) **cierra el
  menú**, porque su índice de línea puede haber dejado de ser esa línea (escucha de transacciones de
  `TableMenu` + bandera de "cambio propio" mientras ejecuta una entrada; alinear, que deja el menú
  abierto, es cambio propio). Re-apuntarlo exigiría seguir la línea a través de cada transacción:
  cerrar es más simple y nunca deja un menú mintiendo. Clic fuera (salvo en su `owner`, que lo alterna),
  scroll (salvo el del propio menú) o resize cierran.
  **Pistas de atajos (`kbd`, a la derecha, atenuadas):** `menuShortcutHints(mac)` = los acordes de
  `lib/tableShortcuts.ts` (misma fuente que el keymap y Ajustes → Atajos) escritos con `shortcutText`
  (`⌘↩` / `Ctrl+Enter`). Solo en entradas que hacen **lo mismo** que su acorde (los acordes actúan sobre
  la selección y un asa selecciona su línea antes de abrir el menú; un test compara el documento
  resultante menú ↔ acorde): fila → *Insert below* (`insertRowBelow`), *Duplicate row* (`duplicateRow`,
  **no** en la cabecera: el acorde no la duplica), *Move up/down* (`moveRowUp/Down`), *Delete row*
  (`deleteRows`); columna → *Insert right* (`insertColumnRight`), *Move left/right*
  (`moveColumnLeft/Right`), *Delete column* (`deleteColumns`); celda → *Insert row below*, *Delete row*,
  *Insert column right*, *Delete column*, pero las de fila solo si la selección es un cursor o cabe en esa
  fila (y las de columna en esa columna): con varias, el acorde actuaría sobre todas. Sin pista: insertar
  encima/a la izquierda, duplicar columna, vaciar, ordenar, alinear, *Clear N cells* (`Supr`/`⌫` no es
  un acorde de `tableShortcuts`) y *Delete table*.
  - **Columna:** "Column · <cabecera>" (o "Column N"); Insert left/right, Duplicate · Move left/right ·
    Align · *Reset width* (`data-entry="resetWidth"`, acción `{ type: 'columnWidth', width: null }`, sin
    pista de atajo; solo con `columnWidths` —`TableMenuState.columnWidths` → `TableMenuData.widths`—,
    oculta en `plain`; **deshabilitada si la columna no tiene ancho**, "This column already fits its
    content": aquí decide el ancho y no el comando, porque `setColumnWidth(col, null)` "puede" correr
    —no-op— también en una automática) · Sort A→Z/Z→A (1→9/9→1 si `isNumericColumn` del cuerpo) · Clear
    column (cuerpo) · Delete (rojo; deshabilitada en la única columna: "A table needs at least one column").
  - **Fila:** "Row N"; Insert above/below, Duplicate · Move up/down · Clear row · Delete. **Cabecera**
    ("Header"): mismas entradas con insertar encima / mover / eliminar deshabilitadas ("The header is
    fixed"), "Clear header", y la nota del candado. Duplicarla sí está permitido (la copia es fila de
    cuerpo, regla de `tableOps`).
  - **Celda** (clic derecho y toolbar) — **corto a propósito** (lo pidió el usuario; la lista completa
    vive en las asas): grupo Row (Insert row above/below, Delete row), grupo Column (Insert column
    left/right, Delete column), "Clear N cells" con una CellSelection de 2+ celdas, y Delete table (rojo).
    Sin duplicar, alinear ni ordenar.
- **Clic derecho:** sobre una celda de una CellSelection la **conserva** (su `mousedown` derecho se para
  en captura en `view.dom` antes de que el navegador/ProseMirror muevan el cursor); en cualquier otra
  celda, el cursor va al punto pulsado (`posAtCoords`) y el menú actúa en esa celda.
- **Toolbar (`TableButton`):** con la selección en una tabla (`findTablePos`), tooltip "Table options" y
  abre el menú de celda sobre la celda activa (`getSelectionCell`) bajo el botón — así *Delete table*
  sigue accesible desde la toolbar; fuera, "Insert table" y el selector N×M. Pulsarlo de nuevo cierra lo
  abierto. Se quitó la hilera contextual de mini-botones (`+ Row ↑`, `− Col`…) y `tableUtils.ts`.
- **Estilos** (`index.css`, tras § Tables): solo variables del tema (`--text`, `--accent`, `--red`,
  `--bg-editor`, `--bg-0` para el texto sobre acento, `--bg-1`); el cursor de arrastre en
  `body.nf-table-grabbing`.

## Editor: teclado y portapapeles de tablas

Atajos de tabla y copiar/cortar/pegar alrededor de tablas, solo modo markdown. Formato y esquema
(`schemaExtensions`) intactos. Ficheros:
- `src/lib/tableShortcuts.ts` (puro): `tableShortcuts(mac)` → por acción, el nombre de tecla de
  ProseMirror (`pm`) y las teclas a mostrar (`keys`, con `Mod`/`Alt`/`Shift` que traduce `keyLabel`);
  `pairKeys` (↑/↓ en una fila) y `shortcutText(keys, mac)` (`⌘⇧↩` / `Ctrl+Shift+Enter`, para menús).
  Fuente del keymap, de Ajustes → Atajos (`ShortcutsPanel`, sección *Tables*) y de las pistas de los
  menús de tabla (`menuShortcutHints` en `lib/tableControls.ts`, ver "Editor: controles de tabla").
- `src/components/Editor/TableKeymap.ts`: extensión de comportamiento (registrada en `Editor.tsx`, no
  en el esquema). Comandos nuevos en `tableOps.ts` (mismas invariantes: una transacción, cabecera fija):
  `moveSelectedRow(dir)`, `moveSelectedColumn(dir)`, `insertRowBelow`, `insertColumnRight`,
  `duplicateSelectedRow` y `selectionInTable`.
- `src/lib/tablePaste.ts` (puro): `isProseMirrorHtml`, `htmlIsOnlyTable`, `shouldPasteAsTsv`,
  `isTablePicture`.
- `src/components/Editor/tableClipboard.ts`: `handleEditorPaste` (el `handlePaste` de `editorProps`
  de `Editor.tsx`, que ya solo cablea), la extensión `TableClipboard` y `normalizedTable` /
  `normalizePastedSlice` / `tableFromRows` / `cellSelectionText`.

**Atajos** (`Mod` = Ctrl en Windows/Linux, ⌘ en macOS):

| Acción | Win/Linux | macOS | Comando / por qué |
|---|---|---|---|
| Mover fila arriba/abajo | `Alt+↑/↓` | `⌥↑/↓` | `moveSelectedRow`; mismo gesto que mover ítems de lista |
| Mover columna izq./der. | `Alt+←/→` | `⌘⌥←/→` | `moveSelectedColumn`; en macOS `⌥←/→` es saltar palabra y no se pisa |
| Insertar fila debajo | `Mod+Enter` | `⌘↩` | `insertRowBelow`; `Mod+Enter` solo se tapa **dentro** de tablas |
| Insertar columna a la derecha | `Mod+Shift+Enter` | `⌘⇧↩` | `insertColumnRight` |
| Duplicar fila | `Mod+D` | `⌘D` | `duplicateSelectedRow`; la cabecera no se duplica |
| Eliminar fila(s) | `Mod+Shift+Backspace` | `⌘⇧⌫` | `deleteSelectedRows` |
| Eliminar columna(s) | `Alt+Shift+Backspace` | `⌥⇧⌫` | `deleteSelectedColumns`; `Alt` para no chocar con el de filas |

- **Cuándo actúan:** editor editable, selección en una tabla (`selectionInTable`: `CellSelection`, o
  ancla y cabezal en celdas de la misma tabla), sin composición IME y con el menú `/` cerrado (con él
  abierto sus teclas ganan: `SuggestionPluginKey`). Fuera de tablas devuelven `false` y nada cambia:
  `Mod+Enter` sigue siendo el hard break de `LineBreak` (y en un heading lo parte), `Alt+↑/↓` sigue
  siendo `ListItemMove`.
- **Dentro de una tabla el acorde es de la tabla:** en los bordes (primera fila de cuerpo + `Alt+↑`,
  última + `Alt+↓`, primera/última columna, duplicar la cabecera, borrar filas con solo la cabecera,
  borrar la única columna, tablas con celdas combinadas…) se **consume** sin hacer nada. Excepción:
  con el cursor en una **lista dentro de una celda**, `Alt+↑/↓` es siempre de la lista (devuelve
  `false` también en sus extremos; la fila nunca se mueve).
- **Con `CellSelection`:** mover fila/columna solo si abarca una única fila/columna (una fila entera
  seleccionada se mueve y sigue seleccionada); si abarca varias, no-op consumido. Insertar: tras la
  última fila/columna seleccionada (en la cabecera → fila 1). Duplicar: la fila del cabezal; una
  selección dentro de esa fila pasa a las mismas celdas de la copia.
- **Cursor** en la misma transacción (`thenSelect` en `tableOps.ts`): fila nueva → en ella, misma
  columna; columna nueva → en ella, misma fila; duplicar → en la copia con el mismo offset; mover →
  sigue a su celda; eliminar → lo de `tableOps`.
- **Un paso de deshacer por acorde, aislado:** el keymap despacha con `dispatchOwnUndoStep`
  (`tableOps.ts`, compartido con los controles de tabla): `closeHistory` y luego una transacción vacía con
  `closeHistory` (`addToHistory: false`). Sin eso `prosemirror-history` juntaba
  el acorde con lo tecleado < 500 ms antes o después (la reconstrucción de la tabla es "adyacente").
- **`Backspace`/`Delete`/`Mod+Backspace`/`Mod+Delete` con `CellSelection` → vaciar celdas siempre**
  (`clearSelectedCells`; con celdas combinadas, `deleteCellSelection` de prosemirror-tables), también
  si están todas seleccionadas: el `deleteTableWhenAllCellsSelected` de TipTap borraba la tabla entera
  (p. ej. una columna seleccionada en una tabla de una columna). Borrar la tabla sigue en toolbar/menú.
- **Sin redefinir:** `Tab`/`Shift+Tab` (de TipTap `Table`: celda siguiente/anterior; `Tab` en la
  última celda añade una fila de **cuerpo**, también en una tabla solo-cabecera) y `Enter` (línea nueva
  en la celda).
- **Prioridad `150`** (> 100 de `LineBreak`, `ListItemMove` y `Table`); un test registra la extensión
  la **primera** de la lista para comprobar que gana por prioridad y no por orden de registro.
- **Choques revisados:** los handlers globales en captura (`App.tsx`, `SectionWindowApp.tsx`) solo
  miran Ctrl/Cmd **sin Alt** + letras que no son D; el `onKeyDown` del panel de `NoteEditor` solo
  `Ctrl+Shift+E` y `Ctrl+±`; los campos del kanban paran sus eventos (`stopEvent`) y un tablero nunca
  está en una tabla; `AutoCloseBrackets` solo toma `Backspace` dentro de `()` vacío; el menú de Electron
  es `null`. Riesgo conocido: en Windows `Alt+Shift` es el atajo por defecto para cambiar la
  distribución de teclado (se dispara al soltar `Alt+Shift` sin otra tecla en medio; con `⌫` no).

**Copiar / cortar una `CellSelection`:** el `text/plain` es **TSV** (`cellsToTsv` sobre
`getSelectedCellsData`; con celdas combinadas, el texto en su celda superior-izquierda); una sola celda →
su texto tal cual, sin comillas. Por qué: Excel y Sheets, en pegado normal, leen el `text/html` (la tabla
que ya pone ProseMirror), así que el texto plano decide el "pegar solo valores" de las hojas de cálculo,
los editores/terminal/chat y el propio pegado TSV de NoteFlow; TSV cae en celdas en todas las hojas, y
un trozo de tabla en markdown convertiría su primera fila en cabecera. Va en el `clipboardTextSerializer`
del plugin de `TableClipboard` (prioridad 150 → antes que el `ClipboardTextSerializer` del core de
TipTap); para cualquier otra selección devuelve `''` y sigue el de TipTap, con un salto de línea por
límite de bloque. El HTML no cambia (`data-pm-slice`): pegar en NoteFlow inserta celdas.
**Cortar** = el `cut` nativo de ProseMirror
(`deleteSelection` sobre una `CellSelection` vacía cada celda): las filas quedan, un paso de deshacer.

**Pegar: orden de `handleEditorPaste`** (prop de la vista: corre antes que el `handlePaste` del plugin
de prosemirror-tables):
1. Ancestro con `code` → `false` (texto tal cual).
2. HTML con `data-pm-slice` (copia de NoteFlow) → `pasteSliceInTable`: dentro de una tabla, celdas en
   celdas (el `handlePaste` de prosemirror-tables reimplementado con `__pastedCells`/`__clipCells`/
   `__insertCells` para normalizar en la misma transacción); fuera → nativo.
3. **TSV** (`shouldPasteAsTsv`: `looksLikeTabularText(text)` y HTML vacío, o con una única `<table>` como
   contenido con texto — fuera `<style>`, `<meta>`, `<col>`/`<colgroup>` y envoltorios sin texto como
   `<google-sheets-html-origin>` — **sin formato en línea**). Formato en línea = etiquetas `a[href]`,
   `img`, `b`/`strong`, `i`/`em`, `u`, `s`/`del`/`strike`, `code`, `mark` (salvo el `<b
   style="font-weight:normal">` envoltorio de Google Docs) y, **fuera de hojas de cálculo**, estilos en
   línea de negrita (`font-weight` ≥ 600/`bold`), cursiva, subrayado o tachado (así marca Docs). Motivo:
   Chromium, Word y Docs también ponen TSV en `text/plain` al copiar una tabla, y el texto literal
   perdía enlaces y negritas (revisión 2026-11); con formato, el HTML va al paso 5 (nativo + normalizado).
   Hojas de cálculo (`isSpreadsheetHtml`: `<google-sheets-html-origin>`, namespace/`ProgId` de Excel):
   sus estilos de celda (clases de Excel, `style` del `td` en Sheets) **no** cuentan — siguen por TSV y
   pierden la negrita de celda entera, que markdown sí guardaría pero el texto literal es más fiable —;
   un enlace, una imagen o texto enriquecido dentro de una celda sí las mandan al HTML. **No** se fuerza
   TSV por el marcador de origen: conservar un enlace pesa más que el TSV y el HTML ya se normaliza.
   → `parseDelimited(text, '\t')`. Fuera de una tabla: tabla nueva con
   `tableFromRows` (fila 0 = cabecera; texto **literal**, `\n` → hard break, sin pasar por markdown) y
   `replaceSelectionWith`, como el pegado nativo de un nodo (fuera de una lista igual que el resto).
   Dentro: rellena desde la celda activa creciendo filas/columnas, o la `CellSelection` (recorta/
   repite, como prosemirror-tables); la primera fila pegada son **datos**.
4. Markdown (`looksLikeMarkdown`, sin HTML rico) como antes; dentro de una tabla, una tabla markdown
   pegada entra como celdas (antes quedaba anidada).
5. Resto (HTML rico, tablas web/Word/Docs con formato) → nativo (las marcas se conservan); dentro de una
   tabla, celdas en celdas con sus marcas (normalizadas, alineación de la tabla destino). Una tabla sola
   rodeada de bloques **vacíos** (el `<br />` que Google Docs pone tras la tabla dentro de su envoltorio
   `<b id="docs-internal-guid…">`, `<p></p>`, `<p><br></p>`) también entra como celdas: `loneTableSlice`
   descarta esos bloques antes de `__pastedCells` (que con un bloque de más devuelve null). Con texto
   **real** alrededor, todo entra en la celda del cursor, delante de lo que tenía, con las tablas
   aplanadas a texto (nada se pierde, ni de lo pegado ni de la tabla destino).

Las transacciones propias llevan `paste: true` pero **no** `uiEvent: 'paste'`: así las paste rules de
TipTap no convierten `**x**` ni URLs del texto de las celdas en marcas.

**Normalización** (`normalizedTable`, idempotente: `null` si ya es válida): celdas combinadas expandidas
(el contenido en la superior-izquierda, el resto vacías), filas irregulares rellenadas, filas sin celdas
fuera, fila 0 = `tableHeader` (aunque el HTML no tuviera `<thead>`/`<th>`) y el resto `tableCell` (los
`<th>` de una columna de cabecera pasan a celdas; con varias filas de cabecera solo la 0 lo es), tablas
anidadas aplanadas a texto (una línea por fila, celdas unidas con ` · `), y la alineación y el **ancho**
de cada celda = los de la **cabecera de su columna** (una cabecera con `colspan` alinea todas sus columnas
y da a cada una su entrada de `colwidth`; los `text-align` inline de Sheets en celdas del cuerpo se
descartan). Los anchos solo existen si el HTML es de NoteFlow (`data-nf-colw`, ver "Editor: tablas"): el
`colwidth` en px de otro editor ProseMirror no se lee, así que copiar/pegar una tabla dentro de la app
conserva anchos y lo de fuera llega automático; el markdown pegado como texto, nunca (`columnWidths:
false`). Pegando celdas **dentro** de una tabla, cada celda toma la alineación y el ancho de su columna
destino (`columnFormat` de la tabla destino; columnas que crezca el pegado: las de su nueva cabecera). Se aplica en
`TableClipboard`: `transformPastedHTML` quita `<caption>` (ProseMirror lo sacaba como párrafo encima;
decidido quitarlo para que una tabla web entre como celdas también dentro de otra tabla);
`transformPasted` normaliza las tablas **cerradas** del slice (las abiertas por los bordes, copias de
celdas, se dejan); y `appendTransaction`, tras cualquier transacción con `paste`/`uiEvent: 'paste'`,
normaliza las tablas que toca el cambio (rango del diff del documento; las demás no se tocan) — así las
filas copiadas de NoteFlow pegadas fuera de una tabla (slice abierto → tabla sin cabecera) quedan con
cabecera, en el mismo paso de deshacer (transacción añadida). Si solo cambian tipos/atributos,
`setNodeMarkup` celda a celda (posiciones y selección intactas); si cambia la forma, se reemplaza la
tabla y la selección vuelve a sus celdas (con su offset si la celda no cambió). Pegando celdas dentro
de una tabla se conservan las alineaciones y los anchos de la tabla destino (también sobre la cabecera).

**Qué estaba roto antes (2026-11, comprobado con HTML real de Excel, Sheets y una tabla web):** las
tablas sin `<th>` (Excel, Sheets, muchas webs) se guardaban con una cabecera **vacía** `|   |   |` y la
primera fila real como cuerpo; las celdas combinadas daban filas desiguales que al reabrir desplazaban
celdas; una tabla anidada colaba sus filas en la de fuera (`tableElToMd` usa `querySelectorAll('tr')`);
`<th>` en filas de cuerpo; TSV pegado dentro de una celda → texto literal con tabuladores; HTML/markdown
con tabla pegado dentro de una tabla → tabla anidada (markdown destrozado); copiar celdas daba
`a\n\n\n\nb`; Excel insertaba además la **imagen** del rango; y `Supr` con todas las celdas
seleccionadas borraba la tabla.

**Imagen del rango (Excel/Numbers):** el `onPaste` del wrapper de `Editor.tsx` no inserta la imagen del
portapapeles si `isTablePicture(text, html)` (hay `<table` en el HTML o el texto es TSV).

**Pegar imágenes** (`lib/imagePaste.ts`, puro; `ImagePaste`): "Copiar imagen" de un navegador pone la misma imagen
dos veces, como `<img>` en el HTML y como fichero PNG. ProseMirror pegaba el HTML y el `onPaste` del wrapper,
después, el fichero: salía duplicada. Ambos preguntan ahora a `imagePasteOf` (solo hay decisión si viene un fichero):
- `file` (solo el fichero; `handlePaste` devuelve true): una única `<img>` sin texto. Se prefiere al enlace porque
  queda dentro de la nota (o en `assets/` de una vinculada) y no depende de la web.
- `html` (solo ProseMirror): copia de NoteFlow (`data-pm-slice`), celdas con su imagen, una única `<img>` `data:`
  (conserva original, alt y ancho; en una vinculada o dentro de código gana el fichero) o contenido con texto / varias imágenes si
  alguna se verá fuera de su app (`http(s)`, `data:`).
- `both` (texto y luego imagen): el HTML no trae imagen que se vea (captura de pantalla, PowerPoint…).

**Copiar una imagen del editor** (`Ctrl+C`/`Ctrl+X`, o «Copiar» del menú, con la selección en una sola imagen y nada
más: `lib/imageCopy.ts`, puro, con tests en `tests/lib/imageCopy.test.ts`): ProseMirror solo pone HTML y texto, que
WhatsApp, Word o Paint no pegan como imagen. `components/Editor/ImageCopy.ts` deja que ProseMirror copie y, desde su
`handleDOMEvents`, vuelve a escribir el mismo HTML y texto **más el PNG** (canvas del `<img>` ya cargado) con la API
asíncrona `navigator.clipboard.write`. Va por la misma vía renderer → portapapeles que la escritura del evento `copy` y
después de ella, así que la sustituye sin carrera (un IPC a `clipboard.write` del main sí podría llegar antes y ser
pisado). El HTML conserva `data-pm-slice`: pegar en NoteFlow sigue tomando el nodo (ancho y alt), no el PNG. Si la
imagen no se puede leer (sin cargar, o de otro origen —una nota vinculada (`nflinked:`) o una web— que contamina el
canvas) queda solo la copia de ProseMirror; el «Copiar imagen» del menú contextual (`webContents.copyImageAt`) sí copia
esas. Al **soltar** no se duplica: ProseMirror deja seleccionada la imagen
soltada y la del fichero la sustituye. El modo texto nunca pega el HTML.

Tests: `tests/lib/tableKeymap.test.ts` y `tests/lib/tableClipboard.test.ts` (TipTap real cableado como
`Editor.tsx` en `tests/helpers/tableEditor.ts`: teclas por el `handleKeyDown` de ProseMirror y
`ClipboardEvent` reales por sus handlers de copiar/cortar/pegar; markdown resultante + round-trip +
un `undo`), fixtures de portapapeles reales en `tests/helpers/clipboardFixtures.ts` (Excel, Sheets,
tabla web, lista de Word, código de VS Code), `tests/lib/tablePaste.test.ts`,
`tests/lib/tableShortcuts.test.ts` y los comandos nuevos en `tests/lib/tableOps.test.ts`.
