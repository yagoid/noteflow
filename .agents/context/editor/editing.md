# Editor: escritura, caret, menús e inserciones

- [Menú de texto (botón derecho)](#menú-de-texto-botón-derecho)
- [Editor: imágenes redimensionables y la columna Readable](#editor-imágenes-redimensionables-y-la-columna-readable)
- [Editor: hueco bajo el caret al escribir cerca del borde](#editor-hueco-bajo-el-caret-al-escribir-cerca-del-borde)
- [Editor: caret junto a un bloque que abre o cierra la sección (`lib/blockEdges.ts`)](#editor-caret-junto-a-un-bloque-que-abre-o-cierra-la-sección-libblockedgests)
- [Editor: dividers (`---`, `components/Editor/Divider.ts`)](#editor-dividers-----componentseditordividerts)
- [Editor: foco al abrir una nota (título de la nota nueva vs autofocus del cuerpo)](#editor-foco-al-abrir-una-nota-título-de-la-nota-nueva-vs-autofocus-del-cuerpo)
- [Editor: autocierre de paréntesis](#editor-autocierre-de-paréntesis)
- [Editor: barra de formato (fila o etiqueta del margen)](#editor-barra-de-formato-fila-o-etiqueta-del-margen)
- [Editor: cabecera de la nota (título que se va con el scroll)](#editor-cabecera-de-la-nota-título-que-se-va-con-el-scroll)
- [Editor: fragmentos (botón partido del toolbar + menú `/`)](#editor-fragmentos-botón-partido-del-toolbar--menú-)
- [Búsqueda en nota (Ctrl+F): el match activo se centra](#búsqueda-en-nota-ctrlf-el-match-activo-se-centra)

## Menú de texto (botón derecho)

`components/TextContextMenu.tsx`, montado en `main.tsx` **antes** de `<App />`: vale para todas las ventanas
(principal, sticky, de sección, chat). Qué ofrece: `lib/textContextMenu.ts` (puro); sobre qué actúa y cómo:
`lib/textCommands.ts`.

- **Superficies:** el editor vivo (el `.ProseMirror` con `dom.editor`; el HTML estático del chat reutiliza la
  clase y no cuenta), cualquier campo de texto y el texto de solo lectura (una selección bajo el puntero o
  una respuesta del chat, con «Copiar todo»). En el resto, ningún menú. Excalidraw queda fuera.
- **Cortar/copiar/pegar = los comandos de Chromium** (`edit:command` → `webContents.cut/copy/paste`): lanzan
  los mismos eventos que Ctrl+X/C/V, así que pegar pasa por `handleEditorPaste` e `imagePasteOf` y se
  deshace igual. `document.execCommand('paste')` no vale: Electron lo bloquea.
- **Texto plano al copiar** (selección, «Copiar todo», copiar sección): una sola función,
  `editorTextForClipboard` (`lib/sectionClipboard.ts`), con un salto por bloque de texto (también por celda
  de tabla) y ninguno por contenedores (listas, ítems, filas). El serializador del core de TipTap
  (`getTextBetween`) mete un separador por cada nodo de bloque, así que va desactivado
  (`enableCoreExtensions`) y lo sustituye la extensión `ClipboardText`; una `CellSelection` la resuelve
  antes `TableClipboard` como TSV.
- **«Copiar todo»** no toca la selección: escribe en el evento `copy` el HTML de `serializeForClipboard` y el
  texto del documento. «Copiar imagen» pone el PNG para otras apps; `Copiar` sobre la imagen conserva su
  ancho dentro de NoteFlow.
- **Foco y selección no se mueven** (`mousedown` + `preventDefault`); las teclas se leen en captura en
  `window`. Por eso va antes de `<App />`: su escucha, registrada la primera, se queda Escape, flechas y
  Enter sin que los vea nadie más. Cualquier otra tecla lo cierra y sigue su camino. Con la tecla de menú
  o Shift+F10 actúa sobre lo que tiene el foco.
- **Un solo menú:** respeta a quien ya hizo `preventDefault`, salvo en un campo de texto (captura +
  `stopPropagation`: gana al menú de la fila donde está). Al abrirse cierra los menús de la barra lateral con
  un `click` sintético en `body`. Un menú nuevo en otra pieza solo tiene que hacer `preventDefault` (o
  `claimContextMenu`, de `lib/spellingClick.ts`, si quiere la palabra mal escrita de main): el
  escuchador de este va en `window` en burbuja, el último, así que nadie mira después si lo canceló.
- **Corrector ortográfico:** sobre una superficie editable (salvo contraseñas) el menú **no** cancela el
  `contextmenu`, para que main reciba la palabra mal escrita, y espera su respuesta antes de abrirse; si
  hay palabra, su sugerencia más probable e «Ignorar corrección» van en el primer grupo. Detalle en
  `.agents/context/editor/spellcheck.md`.
- **Convive con popovers que se cierran solos:** los eventos de puntero sobre el menú se cortan en captura en
  `window` (`stopImmediatePropagation`) y el menú ejecuta la opción él mismo desde ese `click`
  (`data-command`), no con handlers de React. Así ningún «pulsar fuera» desmonta el popover antes de la
  acción, y pasar del popover al menú no cuenta como salir de él. No hace falta marcar los popovers nuevos.
  Los submenús de `NoteContextMenu` y la tarjeta de `SyncStatusButton` no tienen vigilante de `mouseover`:
  pueden quedar abiertos hasta un click.
- Un scroll lo cierra solo si mueve lo pulsado.
- **Tablas:** el menú de la celda empieza por la corrección de la palabra marcada (`spellingItems`) y
  Cortar/Copiar/Pegar (`clipboardItems`) en vez de abrir este.
- Contraseñas: solo pegar y seleccionar todo. Solo lectura: solo copiar.

Tests: `tests/lib/textContextMenu.test.ts`, `tests/components/textContextMenu.test.ts`,
`tests/lib/tableControls.test.ts`.

## Editor: imágenes redimensionables y la columna Readable

La imagen es un nodo **inline** (`ResizableImage.tsx`) dentro de un párrafo; el ancho redimensionado es el
atributo `width` (`![alt](src){width=N}`).

- **En Readable (decisión del usuario):** una imagen pequeña queda alineada a la izquierda de la columna; si
  se agranda por encima de la columna **rompe sus márgenes** y crece centrada sobre ella hasta el ancho de
  contenido del editor. Solo imágenes **con `width`** en párrafos o encabezados de primer nivel (también
  dentro de un enlace o una marca); en listas, citas o tablas siguen acotadas a su bloque. Una sin `width` se
  queda en la columna aunque su tamaño natural sea mayor.
- **CSS** (`.nf-image.is-sized` en `index.css`): ancho explícito acotado por el contenedor
  `.editor-readable` menos los paddings del `.ProseMirror` y los 6 px del scrollbar, que `100cqw` incluye.
  Los márgenes verticales van inline y el horizontal en CSS (un `margin` inline ganaría a la regla).
- **Arrastre** (`resizeBounds`): mientras cabe se ancla a la izquierda y al romper la columna al centro, para
  que el tirador siga al cursor. El ancho se acota con los **mismos términos que el tope CSS** y exige los
  mismos bloques que el selector CSS, así lo guardado coincide con lo pintado.
- **Título alineado con la columna** (`useReadableTitleInset.ts`): el título y la fecha no están en el
  `.ProseMirror` (en Modo markdown van dentro del scroller, en Modo texto encima del textarea), así que las
  reglas de la columna no les llegan y su borde se **mide** (padding del `.ProseMirror` + columna
  centrada en su content box; en modo texto, el padding del textarea) y se escribe como `--title-inset`.
  Si cambia cómo se centra la columna (otro selector, otro padding), esa fórmula tiene que seguirlo.

## Editor: hueco bajo el caret al escribir cerca del borde

`Editor.tsx` fija `scrollThreshold` y `scrollMargin` de ProseMirror con el **mismo valor**
(`DEFAULT_CARET_SCROLL_GAP`). Con los defaults, al teclear en la última línea visible el caret quedaba pegado
al borde inferior.

- **threshold === margin** a propósito: en cuanto el caret entra en la franja, scrollea línea a línea
  manteniendo el hueco. Un margin mayor haría saltar el contenido de golpe.
- Solo afecta a transacciones con `scrollIntoView()` (teclear, Enter, flechas, pegar, undo); los clicks no
  scrollean. La búsqueda en nota no depende de esto (centra el match a mano).
- El `padding-bottom` del `.ProseMirror` debe ser **mayor** que el hueco inferior; si no, al final del
  documento el scroll se clampa antes y el hueco no se alcanza.
- La ventana sticky pasa un hueco compacto (`caretScrollGap`, `STICKY_CARET_SCROLL_GAP` en `StickyApp.tsx`):
  en una ventana tan baja las franjas casi se solaparían.

## Editor: caret junto a un bloque que abre o cierra la sección (`lib/blockEdges.ts`)

El editor no tiene gap cursor (no usa StarterKit): junto al bloque que abre o cierra la sección no hay una
línea vacía para el caret si no hay nada más a ese lado. Sin arreglo, sobre una tabla o checklist que abre la
sección no se podía escribir, y un clic bajo el texto dejaba el caret al final de la última línea. Cuenta
cualquier bloque salvo un **párrafo vacío** (`needsEdgeParagraph`): ya es esa línea, así que nunca se crean
líneas vacías en cadena.

- **Extensión `BlockEdges`** (`components/Editor/BlockEdges.ts`, prioridad 160 para ir antes que las flechas
  de tablas y bloques de código): ↑/← al principio del bloque que empieza el documento crean un párrafo
  vacío encima; ↓/→ al final del que lo termina, uno debajo. ←/→ solo desde la primera o última posición;
  ↑/↓ desde la primera o última línea visual (`view.endOfTextblock`). En una lista, desde el ítem más
  profundo al final. **Párrafos y encabezados solo con ↑/↓**: ←/→ al principio o final del texto son
  demasiado habituales para crear una línea. Con el menú `/` abierto, componiendo (IME) o en solo lectura,
  las flechas son las del editor.
- **Clic** en el hueco por debajo del último bloque o por encima del primero hace lo mismo (`handleClick`).
- El párrafo es una edición normal y se queda; como un párrafo vacío inicial o final no se serializa,
  moverse no cambia el markdown guardado (`tests/lib/blockEdges.test.ts`).
- `caretBesideBlock` es la misma función que usa el dibujo, que además tiene sus propias flechas,
  `Ctrl+Home/End` y Enter (ver `.agents/context/editor/drawing.md` § "Dibujo seleccionado").

## Editor: dividers (`---`, `components/Editor/Divider.ts`)

Es el `HorizontalRule` de TipTap con lo que le faltaba a un átomo de 1 px; el formato no cambia.

- **Nunca se sustituye al escribir o pegar:** con el divider seleccionado como nodo, ProseMirror borraría el
  nodo y escribiría en su sitio. Comparte el guard del dibujo (`selectedAtom.ts`): el texto va a una línea
  debajo, y `Enter` / `Shift+Enter` / `Ctrl+Enter` la crean siempre **debajo** (el Enter de ProseMirror la
  pondría encima si el divider abre la sección). `priority: 110` para ir antes que `HardBreak`. Backspace y
  Supr lo borran.
- **Selección visible** y zona de clic ampliada con `hr::before` (solo editable), sin mover nada.
- **Clic en sus márgenes** (`clickBesideDivider`): el navegador llevaba el caret al bloque de abajo desde los
  dos lados. Por encima, va al final del bloque anterior; entre dos dividers, o junto a un bloque que no es
  párrafo, selecciona el divider para escribir debajo. El clic no inserta nada (un párrafo vacío en medio sí
  se serializaría).
- **Formato:** `---` pegado a texto sin línea en blanco, `***`, `___` o `- - -` escritos en el markdown no se
  leen como divider. Tests: `tests/lib/divider.test.ts`.

## Editor: foco al abrir una nota (título de la nota nueva vs autofocus del cuerpo)

TipTap aplica su `autofocus` en un `setTimeout(0)` y el foco cae un frame después
(`requestAnimationFrame`). Por eso un `setTimeout(0)` que enfoque otro campo **pierde** la carrera.

- **Nota recién creada** (`newlyCreatedNoteId`): `NoteEditor` calcula en render `titleClaimsFocus` y monta
  el `Editor` con `autoFocus={false}` (y se salta el foco del textarea del Modo texto). Un efecto enfoca y
  selecciona el título sin timers cuando `titleDraft` ya es el de la nota nueva (un `NoteEditor` reutilizado
  pinta aún el título anterior en el primer render) y consume el flag.
- `Editor.tsx` **congela `autoFocus` al montar**: `useEditor` re-sincroniza las opciones en cada render y
  TipTap lee `autofocus` en vivo al disparar su timeout, así que consumir el flag re-renderizando con
  `autoFocus` a `true` volvería a robar el foco.
- `createPopulatedNote` (plantillas, perfil IA) no pone el flag a propósito (comentario en el store).

## Editor: autocierre de paréntesis

Extensión `components/Editor/AutoCloseBrackets.ts` sobre el plugin de `src/lib/autoCloseBrackets.ts`, sin
DOM y testeado contra un `EditorState` pelado (`tests/lib/autoCloseBrackets.test.ts`). Solo `()`.

- `(` con selección vacía → `()` con el caret dentro (no si sigue una letra o dígito); con selección dentro
  de un textblock → la envuelve. Cada caso es una transacción (un Ctrl+Z).
- **Solo los `)` autoinsertados** se saltan al teclear `)` o se borran en pareja con Backspace. El plugin
  guarda cada par y lo olvida en cuanto deja de estar vivo (el caret sale, hay selección, cambian de
  textblock o desaparece uno). Lo borrado se detecta **releyendo el carácter** en la posición mapeada:
  `mapResult().deletedAfter` también marca una inserción pura en esa posición. Así un `)` escrito a mano,
  pegado o restaurado por undo nunca se salta ni se borra.
- Backspace va con `priority: 200` (por encima del keymap core). Aplica también en código. No actúa
  durante IME; con Ctrl/Meta no llega `handleTextInput`.
- **Trampa con las input rules:** el plugin de input rules de TipTap va **siempre antes** que cualquier
  plugin de extensión en `handleTextInput`. La regla de imagen (`![alt](src)`) termina en `)` y se come el
  `)` tecleado delante del autoinsertado, que quedaría colgando. `dropClosedByInputRule`
  (`appendTransaction`) lo borra, detectando la transacción de la regla por su meta; el historial la agrupa
  con la regla (un Ctrl+Z). Efecto lateral aceptado: en ese caso Backspace ya no revierte la imagen a texto
  (`undoInputRule`); Ctrl+Z sí.

## Editor: barra de formato (fila o etiqueta del margen)

Dos formas de la misma barra, según Ajustes → Editor → «Formatting toolbar»: **Siempre visible** (por
defecto; `EditorToolbar.tsx`, una fila bajo el título que flota al hacer scroll, § "Editor: cabecera de la
nota (título que se va con el scroll)") y **Plegada** (`ToolbarLineTag.tsx`, una etiqueta en
el margen a la altura de la línea del cursor que abre una ficha). Las acciones salen de un solo sitio
(`toolbarItems.ts`) para que las dos formas no se separen; solo cambia la disposición. Diseño elegido por el
usuario en prototipo (variante «D · Margen del cursor»): <https://claude.ai/artifact/JnuBtSCfy2nTFtk6PPo31v>.
UX en la skill `noteflow-features`.

- **Ajuste por dispositivo, no sincronizado** (`localStorage`, `noteflow-formatting-toolbar`; ausente =
  siempre visible). Motivo: cuánta interfaz quiere una pantalla es de esa pantalla. Las demás ventanas lo
  siguen por el evento `storage`. La chincheta de la barra cambia este mismo ajuste.
- **Neutra a propósito:** celdas sin color, lo seleccionado y el hover como la barra original
  (`surface-3` + `text`). El único color es la línea de 1 px del borde derecho de la etiqueta, que dice el
  tipo de línea (títulos, listas/tareas/citas, código, texto). Sin divisor entre la cabecera y el texto.
- **El texto no se mueve con la etiqueta.** Plegada, el scroller lleva `.line-tag-on`, que reserva el hueco
  en el padding izquierdo (`--pm-pad-l`, `editorToolbar.css`) con las mismas variantes que el índice
  flotante y la barra lateral flotante. Una regla nueva que fije `--pm-pad-l` en el editor necesita su
  variante con `.line-tag-on`, o la etiqueta tapará el texto. La etiqueta se coloca a la izquierda del
  asa ⋮⋮ de una tarea y del riel de progreso de una checklist.
- **Nunca quita el foco al editor:** celdas y etiqueta actúan en `mousedown` con `preventDefault` (y con
  teclado por el `click` de `detail === 0`), como `TableButton` y `SnippetsButton`.
- **La ficha no se cierra mientras uno de sus desplegables está abierto** (selector o menú de tabla,
  menú o modal de fragmentos, campo de enlace): esos viven en portales o dentro de los botones, y cerrar la
  ficha los desmontaría. Los botones avisan con `onOpenChange`; el cierre por Esc y clic fuera
  (`useDismiss`) se suspende mientras tanto.
- **Fila estrecha sin medir:** cuándo los tipos de línea se pliegan en una celda con desplegable se calcula
  con las medidas de las celdas, copiadas de `editorToolbar.css` en constantes de `EditorToolbar.tsx`; si
  cambias una, cambia la otra. El ancho disponible es el de `.ftb-bar`, no el de la tira de celdas
  (`.ftb-scroll`, que mide lo que sus celdas para poder ser la píldora): medir la tira haría que nunca
  saliera del modo estrecho.
- Ni la sticky ni el panel de la vista de contenido tienen barra (`hideToolbar`), en ninguna de las dos
  formas; tampoco el Modo texto ni un editor de solo lectura.

## Editor: cabecera de la nota (título que se va con el scroll)

En Modo markdown, `NoteEditor` pasa el bloque de título y fecha (y la cabecera de una nota vinculada) al
`Editor` como `header`, que lo pinta **dentro del scroller** (`.editor-scroll.has-note-head`): se va con el
texto. La barra de formato fijada y la barra de cola de agentes no se van: se quedan arriba y se convierten
en **píldoras flotantes** (fondo de superficie, anillo de borde, sombra) que el texto pasa por debajo. Piezas:
`Editor/useNoteHead.ts` (medidas) y `index.css` § note header (posición y animación).

- **Animación ligada al scroll, no a un umbral:** la timeline `--note-scroll` (`scroll-timeline` del
  scroller) recorre el cambio a lo largo del alto del bloque de título (`--note-title-h`); a medio título,
  medio cambio, y volver arriba lo deshace. Lo pidió el usuario así; con `prefers-reduced-motion` salta al
  final del recorrido (`steps(1, end)`). En reposo (`scrollTop` 0) se ve como una cabecera fija.
- **Barra de formato:** `position: sticky; top: 0`, así que sube con el título y se queda arriba justo
  cuando el título termina de irse. La fila es transparente y sin eventos de puntero; solo la tira de
  celdas los recibe, para no robar clics al texto de los lados.
- **Barra de agentes:** vive en una capa sticky de alto 0 (`.note-head-float`) que va **después** del
  título en el DOM (orden de tabulación título → barra → toolbar → texto) y unos márgenes la devuelven arriba
  del scroller. La fila del título le guarda el sitio con `--agent-bar-room` (medido). Al flotar sube a la
  línea de la píldora de la barra de formato, y son dos bloques separados por un hueco.
- **Flotando, la barra de formato va siempre en su forma compacta** (tipos de línea en una celda con
  desplegable), lo pidió el usuario; en reposo sigue la regla de ancho de siempre. Con ancho para la forma
  completa, `EditorToolbar` (`morphOnScroll`) pinta **las dos** y la misma timeline encoge el grupo de tipos
  de línea y abre la celda compacta: la píldora se estrecha con el scroll y se ensancha al volver, sin un
  cambio de estado en JS. Los anchos animados salen de las constantes de celda (`--ftb-blocks-w`) y del
  ancho fijo de la celda compacta (`--ftb-one-w` en `index.css`): si cambia `.ftb-one`, cambia ese valor.
  Si ni compacta cabe junto a la píldora de agentes, se aparta a la izquierda y se estrecha (`--ftb-float-shift` / `--ftb-float-max`); entonces la fila
  de dentro (`.ftb-scroll`) se desliza de lado con los bordes difuminados **dentro** de la píldora
  (`.ftb-strip`), porque una máscara en la píldora recortaría su borde y su sombra.
- **Lo que vive fuera del scroller y empezaba bajo la cabecera** lee `--note-head-h` (título + fila de la
  barra): el índice flotante y la tira del sidebar flotante (`SidebarShell` lo suma al `top` del ancla).
  Un elemento nuevo en esa situación necesita lo mismo, o quedará al lado del título.
- **El texto llena lo que queda sin hacer scroll en una nota corta:** el scroller es una columna flex y el
  `.ProseMirror` crece (`flex: 1 0 auto`), en vez de `min-height: 100%`, que sumado a la cabecera haría
  que toda nota se pudiera desplazar.
- **Eventos del título dentro del `Editor`:** el `onPaste`/`onDrop` de imágenes del editor ignora lo que
  viene de `.note-head`; el título se monta y desmonta con el editor (cambiar de sección lo remonta).
- **Modo texto, sin cambios:** el `<textarea>` es su propio scroller; meter el título dentro obligaría a
  sacarle el scroll, del que dependen la búsqueda (div espejo) y el caret. Ahí la cabecera sigue fija.
- `scroll-padding-top` del scroller marca la franja que tapan las píldoras: el salto del índice la respeta,
  el hueco superior del caret le suma lo mismo (`NOTE_HEAD_PILL_BAND` en `Editor.tsx`) y la búsqueda en
  nota se abre por debajo de ella.

## Editor: fragmentos (botón partido del toolbar + menú `/`)

Contenido reutilizable que se inserta en el cursor (`Editor/SnippetsButton.tsx` + `SnippetsModal.tsx`; lógica
pura en `lib/snippets.ts`, tests en `tests/lib/snippets.test.ts` y `tests/lib/snippetInsert.test.ts`).
Persistencia en `snippets.json` (`.agents/context/architecture.md`); UX en la skill `noteflow-features`.

### Variables y formato de fecha

- `{date:FORMATO}`, `{time:FORMATO}` y `{datetime:FORMATO}` formatean **el mismo instante** (el del clic);
  solo cambia el formato por defecto. Cualquier otra `{…}` se deja tal cual (no hay escape). El formato no
  puede contener llaves.
- **Tokenizador propio estilo moment/dayjs** (`formatDateToken`), no los tokens de date-fns, donde `dd`, `D`
  o `YYYY` significan otra cosa. Texto literal entre `[corchetes]`, coincidencia más larga primero, `yyyy`/`yy`
  como alias del año. **`MM` = mes, `mm` = minutos**: lo avisan la leyenda y la vista previa del modal.
- **Nombres de día y mes = tablas estáticas EN/ES** por idioma de la UI, no `Intl.DateTimeFormat`: la salida
  debe ser idéntica en cualquier build de ICU (los meses cortos en español varían) y testeable.

### Inserción (`snippetCommands.ts`)

- Mismo camino que pegar markdown (`htmlFromMarkdown` → `parseSlice` → `replaceSelection`). Una sola línea sin
  sintaxis de bloque (`isInlineSnippet`) entra como slice inline abierto, unida al texto del cursor y
  conservando los espacios de los bordes. Un fragmento de bloques que acaba en línea en blanco deja el caret
  en un párrafo vacío debajo. Dentro de un bloque de código entra como texto plano.
- Solo en modo markdown y editable: el toolbar no existe en Modo texto ni en stickies.

### En el menú `/`

Tras los comandos integrados, bajo un encabezado *Snippets* (no es ítem: las flechas no lo recorren), en el
orden configurado. Lógica en `lib/slashItems.ts` (tests en `tests/lib/slashItems.test.ts`). Se filtran por
nombre y por las keywords sin traducir `snippets`/`fragmentos`. La inserción reexpande con `new Date()` y usa
el mismo `insertSnippet`. La extensión hace `ensureLoaded()` en su `onCreate`: el botón del toolbar es
configurable y puede no montarse. `SlashCommandItem.id` es la key de React porque los títulos se repiten.

### Modal

Se portaliza dentro del árbol del editor, así que sus eventos React burbujean hasta `Editor.tsx` y
`NoteEditor.tsx`: la raíz para `keydown`/`paste`/`drop` y lleva `OWN_KEYS_PROPS`; Escape va por un listener
de `window` en captura.

### Sin siembra inicial

Con la lista vacía, el clic principal abre el modal con sugerencias. Sembrar un fragmento por defecto lo
duplicaría al fusionar dos dispositivos (ids distintos) y volvería tras borrarlo. Las sugerencias se copian
en el idioma actual al añadirlas; luego son contenido del usuario.

### Autoguardado y recarga (`snippetsStore`)

- Cambios estructurales (añadir, borrar, reordenar, por defecto) se escriben al instante; lo tecleado, con
  debounce y `flush()` al cerrar.
- **Al recargar** (`snippets-updated` o un pull) manda la lista de disco y encima se re-aplican solo los
  `name`/`content` tecleados aún sin escribir (`applyPendingEdits`, puro y testeado). Nunca al revés:
  escribir la lista local pisaría (y subiría) los cambios de otra ventana o del remoto. Cada patch se borra
  de `pendingEdits` solo cuando su escritura aterriza, y una lectura que se solapa con una escritura propia
  se descarta y se repite.
- `snippets:set` en main ignora un payload que no sea array (no vacía el fichero).
- Carga perezosa con el primer editor rich de la ventana o con el botón, lo que llegue antes; esa primera
  carga se suscribe a `snippets-updated` y al `notes-updated` sin ruta de los pulls.

## Búsqueda en nota (Ctrl+F): el match activo se centra

Al cambiar la consulta y en cada next/prev, el match activo queda **centrado verticalmente** en el área de
scroll del editor.

- **Rich** (`InNoteSearchBar.tsx`): `centerInScroller` mide `.nf-search-match-active` (decoración o `<span>`
  de un tablero kanban) contra `EditorHandle.getScrollContainer()`; los scrollers horizontales intermedios
  (`.kanban-scroll`, `pre`) se desplazan lo justo. A mano, en un rAF y **sin `scrollIntoView()`**, que
  movería ancestros `overflow: hidden`. El `tr.scrollIntoView()` no sirve: el foco está en el input y solo
  llevaría el match al borde.
- **Raw** (`RawNoteSearchBar.tsx`): el resaltado es un **div espejo** bajo el `<textarea>` transparente. La
  posición del match se **mide** en el espejo (`offsetTop` del `<mark>` activo), nunca contando `\n` × alto
  de línea, que falla con líneas que hacen wrap. Para que el espejo haga wrap igual: copia los estilos de
  texto, suma el ancho del scrollbar del textarea a su padding derecho y termina en `​` (un `\n` final
  crea línea en el textarea pero no en un div `pre-wrap`).
- Re-casar tras editar el texto no salta al primer match: solo una consulta nueva lo hace.
