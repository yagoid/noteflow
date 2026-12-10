# Editor: escritura, caret, menús e inserciones

- [Menú de texto (botón derecho)](#menú-de-texto-botón-derecho)
- [Editor: imágenes redimensionables y la columna Readable](#editor-imágenes-redimensionables-y-la-columna-readable)
- [Editor: hueco bajo el caret al escribir cerca del borde](#editor-hueco-bajo-el-caret-al-escribir-cerca-del-borde)
- [Editor: caret junto a un bloque que abre o cierra la sección (`lib/blockEdges.ts`)](#editor-caret-junto-a-un-bloque-que-abre-o-cierra-la-sección-libblockedgests)
- [Editor: dividers (`---`, `components/Editor/Divider.ts`)](#editor-dividers-----componentseditordividerts)
- [Editor: foco al abrir una nota (título de la nota nueva vs autofocus del cuerpo)](#editor-foco-al-abrir-una-nota-título-de-la-nota-nueva-vs-autofocus-del-cuerpo)
- [Editor: autocierre de paréntesis](#editor-autocierre-de-paréntesis)
- [Editor: fragmentos (botón partido del toolbar + menú `/`)](#editor-fragmentos-botón-partido-del-toolbar--menú-)
- [Búsqueda en nota (Ctrl+F): el match activo se centra](#búsqueda-en-nota-ctrlf-el-match-activo-se-centra)

## Menú de texto (botón derecho)

`components/TextContextMenu.tsx`, montado en `main.tsx` **antes** de `<App />`: vale para todas las ventanas (principal,
sticky, de sección, chat). Qué ofrece: `lib/textContextMenu.ts` (puro); sobre qué actúa y cómo lo hace: `lib/textCommands.ts`.

- **Superficies:** el editor vivo (el `.ProseMirror` con `dom.editor`; el HTML estático del chat reutiliza la clase y no
  cuenta), cualquier campo de texto (también los de un widget del editor y el modo texto) y el texto de solo lectura: una
  selección bajo el puntero o una respuesta del chat (`.chat-md`, «Copiar todo»). En el resto, ningún menú. Excalidraw, fuera.
- **Cortar/copiar/pegar = los comandos de Chromium** (`edit:command` → `webContents.cut/copy/paste`): lanzan los mismos
  eventos que Ctrl+X/C/V, así que pegar pasa por `handleEditorPaste` e `imagePasteOf` y se deshace igual.
  `document.execCommand('paste')` no vale (Electron lo bloquea). En modo markdown, TipTap usa un salto por
  límite de bloque al copiar o cortar como texto plano, así una línea vacía sigue siendo una sola línea.
  «Copiar todo» no toca la selección: escribe en el evento `copy` el HTML de `serializeForClipboard` y el
  texto de todo el documento (`wholeEditorTextForClipboard`), con un salto entre bloques de texto y sin
  añadir saltos por contenedores de listas, citas o tablas. Conserva los nodos con `renderText` propio.
  «Copiar imagen» (`edit:copy-image-at`) pone el PNG, para otras apps; `Copiar` sobre la imagen conserva
  su ancho dentro de NoteFlow.
- **Foco y selección no se mueven** (`mousedown` + `preventDefault`); las teclas se leen en captura en `window`. Por eso
  va antes de `<App />`: su escucha, registrada la primera, se queda Escape/flechas/Enter sin que los vea nadie más.
  Cualquier otra tecla lo cierra y sigue su camino. Con la tecla de menú / Shift+F10 actúa sobre lo que tiene el foco.
- **Un solo menú:** respeta a quien ya hizo `preventDefault`, salvo en un campo de texto (captura + `stopPropagation`: gana
  al menú de la fila donde está). Al abrirse cierra los menús de la barra lateral con un `click` sintético en `body`
  (es lo que escuchan para cerrarse). Un menú nuevo en otra pieza solo tiene que hacer `preventDefault`.
- **Convive con popovers que se cierran solos:** los eventos de puntero sobre el menú (de `pointerdown` a `click`, y
  mover/entrar/salir) se cortan en captura en `window` (`stopImmediatePropagation`), y el menú ejecuta la opción él mismo
  desde ese `click` (`data-command`), no con handlers de React. Así ningún «pulsar fuera» (`mousedown` en `document`,
  `pointerdown` en captura en `window`, `click`…) desmonta el popover antes de la acción, y pasar del popover al menú no
  cuenta como salir de él (vistazo de grupo, barra flotante, submenús al pasar el ratón); al seguir fuera, los vigilantes
  de `mouseover` cierran el vistazo y la barra. Los submenús de `NoteContextMenu` y la tarjeta de `SyncStatusButton` no
  tienen vigilante: pueden quedar abiertos hasta un click o hasta volver a pasar por ellos. Depende también de ir antes de `<App />`: no hace falta marcar los popovers nuevos.
- Se cierra con un scroll solo si mueve lo pulsado (el chat desplazándose aparte no lo cierra).
- **Tablas:** el menú de la celda (solo con botón derecho) empieza por Cortar/Copiar/Pegar (`clipboardItems`) en vez de abrir
  este; el clic dentro de un texto seleccionado lo conserva.
- Contraseñas: solo pegar y seleccionar todo. Solo lectura: solo copiar.

Tests: `tests/lib/textContextMenu.test.ts`, `tests/components/textContextMenu.test.ts` (popovers), `tests/lib/tableControls.test.ts`.

## Editor: imágenes redimensionables y la columna Readable
La imagen es un nodo **inline** (`ResizableImage.tsx`, `inline: true`, `allowBase64`) dentro de un
párrafo; el ancho redimensionado es el atributo `width` (`![alt](src){width=N}`). Estructura DOM:
`p > span.react-renderer.node-image > span.nf-image[data-node-view-wrapper] > img`.
- **Readable (decisión del usuario):** una imagen pequeña queda alineada a la izquierda **de la
  columna** (como en Full); si se agranda por encima de la columna **rompe sus márgenes**: crece
  centrada sobre la columna (media por lado, hacia los márgenes) hasta todo el ancho de contenido del
  editor. Solo imágenes **con `width`** en párrafos o **encabezados de primer nivel**
  (`.ProseMirror > :is(p, h1, h2, h3)`, también dentro de un enlace, negrita…: ProseMirror pone la marca
  entre el bloque y la imagen; en listas, citas o tablas siguen acotadas a su bloque); una sin `width` se queda en la columna aunque su tamaño
  natural sea mayor.
- **CSS** (`index.css`, `.nf-image.is-sized`): el wrapper recibe `--img-w` y un **ancho explícito**
  `min(--img-w, max(100%, 100cqw - --pm-pad-l - --pm-pad-r - 6px))` (con shrink-to-fit se quedaría en el
  ancho del párrafo) y `margin-left: min(0px, (100% - ancho) / 2)` — 0 mientras cabe, negativo y
  centrado al pasarse. `100%` = el párrafo (bloque contenedor); `100cqw` = el contenedor
  `.editor-readable`, que incluye el scrollbar del scroller: se restan siempre sus 6 px
  (`::-webkit-scrollbar`), así a lo sumo quedan 3 px por lado sin usar cuando no hay scroll, nunca se
  mete en el padding. Los márgenes verticales del wrapper van inline (`marginTop/Bottom`) y el
  horizontal en CSS (un `margin` inline ganaría a la regla).
- **Arrastre** (`resizeBounds`): para que el tirador siga al cursor, mientras la imagen cabe se ancla
  a la izquierda (`ancho = derecha − izquierda`) y al romper la columna, al centro
  (`ancho = 2·(derecha − centro de la columna)`); continuo en el ancho de la columna. El ancho se
  **acota** a lo mostrable: en Readable, con los mismos términos que el tope CSS (ancho de
  `.editor-readable` − paddings del `.ProseMirror` − 6 px, `SCROLLBAR_WIDTH`), así lo guardado coincide
  con lo pintado; en el resto, el párrafo. Sin "zona muerta" al encoger tras pasarse. Para el
  breakout exige los mismos bloques que el selector CSS (antes solo `p > .node-image`: una imagen en un
  encabezado o un enlace no rompía la columna, y en un encabezado `resizeBounds` no tenía tope y guardaba
  anchos mayores que lo pintado). Imágenes antiguas con un `width` mayor
  que la columna (antes se veían acotadas) ahora rompen la columna al abrirlas en Readable.

## Editor: hueco bajo el caret al escribir cerca del borde
El editor TipTap (`Editor.tsx`) fija `editorProps.scrollThreshold` y `scrollMargin` con el **mismo
valor** vertical (`DEFAULT_CARET_SCROLL_GAP` = 40 px arriba / 96 px abajo). Por defecto ProseMirror
usa threshold 0 / margin 5 px: al teclear o pulsar Enter en la última línea visible solo scrollea lo
justo para ver el caret, que queda pegado al borde inferior (el `padding-bottom: 12rem` de
`.prose-editor .ProseMirror` sí cuenta en el alto de scroll, pero solo se veía scrolleando a mano).
- **threshold === margin** a propósito: en cuanto el caret entra en la franja, scrollea línea a línea
  manteniendo el hueco. Un margin mayor que el threshold haría saltar el contenido de golpe.
- Solo afecta a transacciones con `scrollIntoView()` (teclear, Enter, flechas, pegar, undo); los
  clicks de ratón no scrollean. La búsqueda en nota **no** depende de esto (el foco está en su input;
  centra el match a mano, ver "Búsqueda en nota").
- El `padding-bottom` del `.ProseMirror` debe ser **mayor** que el gap inferior; si no, al final del
  documento el scroll se clampa antes y el hueco no se alcanza.
- La ventana **sticky** pasa un gap compacto vía prop `caretScrollGap` (`STICKY_CARET_SCROLL_GAP` =
  8/32 px en `StickyApp.tsx`, con `.sticky-editor .ProseMirror` a `padding-bottom: 2.5rem`): en una
  ventana de 200–300 px las franjas de 40+96 px casi se solaparían.

## Editor: caret junto a un bloque que abre o cierra la sección (`lib/blockEdges.ts`)
El editor no tiene gap cursor (no usa StarterKit): junto al bloque de nivel superior que abre o cierra la
sección no hay una línea vacía para el caret si no hay nada más a ese lado. Sin arreglo, sobre una tabla o una
checklist que abre la sección no se podía escribir nada (en una lista o cita el caret solo cae dentro), y un
clic bajo el texto solo dejaba el caret al final de la última línea. Cuenta **cualquier bloque**: tabla,
bloque de código, átomo (kanban, dibujo, regla `---`), lista (viñetas, numerada o checklist), cita, párrafo o
encabezado. Solo queda fuera un **párrafo vacío** (`needsEdgeParagraph`): ya es esa línea, así que nunca se
crean líneas vacías en cadena.
- **Extensión `BlockEdges`** (`components/Editor/BlockEdges.ts`, registrada en `Editor.tsx`, prioridad 160
  para ir antes que las flechas del plugin de tablas y del bloque de código): ↑/← al **principio** del
  bloque que empieza el documento crean un párrafo vacío encima con el caret dentro; ↓/→ al **final** del
  que lo termina, uno debajo. ←/→ solo desde la primera / última posición (inicio de la primera celda,
  fin de la última); ↑/↓ desde cualquier celda de la primera / última fila, en su primera / última línea
  visual (`view.endOfTextblock`). En una lista, desde el primer párrafo del primer ítem / el último del
  ítem más profundo al final (el texto de un ítem con sublista debajo no es el final); en una cita, su
  primer / último párrafo; un párrafo o encabezado de nivel superior, él mismo. **Párrafos y encabezados
  solo con ↑/↓** (en su primera / última línea visual; ↓ crea la línea aunque el caret no esté al final):
  ←/→ al principio / final del texto son demasiado habituales para crear una línea. Con el bloque
  seleccionado como nodo (kanban, regla, dibujo) basta la flecha. Fuera del borde, con el menú `/` abierto, componiendo (IME) o en un editor de solo lectura, las
  flechas son las del editor.
- **Clic** simple en el hueco del editor por debajo del último bloque (su `padding-bottom`) o por encima del
  primero hace lo mismo (`handleClick`, midiendo la caja DOM del bloque). Así, un clic bajo el texto o
  bajo una lista ya no lleva el caret al final de la última línea / ítem sino a una línea vacía debajo
  (para seguir escribiendo en ella o seguir la lista, clic en esa línea); si el borde ya es un párrafo vacío,
  el clic es el del editor y cae en él.
- El párrafo es una edición normal y se queda; como un párrafo vacío inicial o final no se serializa,
  moverse no cambia el markdown guardado (`tests/lib/blockEdges.test.ts`). `caretBesideBlock` es la misma
  función que usa el dibujo (`caretBesideDrawing` delega en ella); el dibujo conserva además sus propias
  flechas, `Ctrl+Home/End` y Enter (ver «Bloque de dibujo»). `Ctrl+Home/End` junto a tablas/código/kanban
  no se tocan.

## Editor: dividers (`---`, `components/Editor/Divider.ts`)
Es el `HorizontalRule` de TipTap (esquema e input rules `---`, `—-`, `___ `, `*** `) con lo que le faltaba a
un átomo de 1 px; el formato no cambia (`---` solo en su bloque):
- **Nunca se sustituye al escribir o pegar:** la flecha ↓ o un clic lo dejan seleccionado como nodo y, por
  defecto, la siguiente tecla lo **borraba** y escribía en su sitio. Comparte el guard del dibujo
  (`selectedAtom.ts`, ver «Bloque de dibujo»): el texto va a una línea debajo, y `Enter` / `Shift+Enter` /
  `Ctrl+Enter` la crean (siempre **debajo**: el Enter de ProseMirror la pone encima si el divider abre la
  sección). `priority: 110`, para ir antes que el `HardBreak`. Backspace / Supr lo borran.
- **Se ve seleccionado** (`hr.ProseMirror-selectednode`: 2 px de acento; antes, ninguna señal) y se acierta con
  el clic: `hr::before` amplía 6 px por lado la zona sin mover nada (solo editable).
- **Clic en sus márgenes** (`clickBesideDivider`): el navegador llevaba el caret al bloque de **abajo** desde
  los dos lados. Por encima, va al final del texto o lista anterior; entre dos dividers, o en la mitad más
  próxima al divider si debajo hay algo que no es un párrafo (lista, tabla, encabezado…), **selecciona el
  divider** para escribir debajo. El clic no inserta nada (un párrafo vacío en medio sí se serializaría). Con
  un párrafo debajo, el clic es el del navegador; en el borde de la sección, el de `BlockEdges`.
- `Editor.tsx` ya no tiene su `onKeyDown` de «Enter tras un HR»: solo podía actuar con un nodo seleccionado
  justo tras un divider, y `Ctrl+Enter` sobre un dibujo ahí lo sustituía por un párrafo.
- **Sin cambiar (formato):** `---` pegado a texto sin línea en blanco, `***`, `___` o `- - -` escritos en el
  markdown no se leen como divider.
- Tests: `tests/lib/divider.test.ts`.

## Editor: foco al abrir una nota (título de la nota nueva vs autofocus del cuerpo)
El `Editor` TipTap se autoenfoca al montar (prop `autoFocus`, por defecto `true`): TipTap aplica su
opción `autofocus` en un `setTimeout(0)` tras crear el editor, y el `focus` en sí cae **un frame
después** (`requestAnimationFrame`). Por eso un `setTimeout(0)` que enfoque otro campo **pierde** la
carrera (era el bug del título de la nota nueva, que se enfocaba así y acababa perdiendo el foco).
- **Nota recién creada** (`createNote`/`createTempNote`/`duplicateNote` ponen `newlyCreatedNoteId`):
  `NoteEditor` calcula en render `titleClaimsFocus` (nota = `newlyCreatedNoteId` y panel activo) y
  monta el `Editor` con `autoFocus={false}`; también se salta el foco del textarea del Modo texto
  (efecto de nota vacía). Un efecto enfoca y selecciona el título sin timers cuando `titleDraft` ya es
  el de la nota nueva (un `NoteEditor` reutilizado pinta aún el título anterior en el primer render;
  reemplazarlo después perdería la selección) y consume el flag (`setNewlyCreatedNoteId(null)`).
- `Editor.tsx` **congela `autoFocus` al montar** (`useState`): `useEditor` re-sincroniza las opciones
  en cada render y TipTap lee `autofocus` en vivo al disparar su timeout, así que consumir el flag (o
  cerrar un rename) re-renderizando con `autoFocus` a `true` volvería a robar el foco.
- `createPopulatedNote` (plantillas, perfil IA) no pone el flag a propósito (ver comentario en el store).

## Editor: autocierre de paréntesis
Extensión `components/Editor/AutoCloseBrackets.ts` (registrada en `Editor.tsx`) que envuelve el plugin
de `src/lib/autoCloseBrackets.ts`; toda la lógica vive en el lib, sin DOM, para testearla contra un
`EditorState` pelado (`tests/lib/autoCloseBrackets.test.ts`). Solo `()`.
- `(` vía `handleTextInput`: selección vacía → `()` con el caret dentro (no si el carácter siguiente
  es letra/dígito, `shouldAutoClose`); selección de texto dentro de un mismo textblock → la envuelve y
  la mantiene seleccionada. Cada caso es **una transacción** (un `Ctrl+Z`).
- **Solo los `)` autoinsertados** se saltan al teclear `)` o se borran en pareja con Backspace en
  `(|)`: el plugin guarda cada par como `{open, close}` (posiciones del `(` y del `)`, mapeadas por
  cada transacción con assoc 1) y lo olvida en cuanto deja de estar "vivo": el caret sale del par por
  cualquier lado (queda fuera de `[open+1, close]`), hay selección, el `(` y el `)` ya no están en el
  mismo textblock, o cualquiera de los dos desaparece. Lo borrado se detecta **releyendo el carácter**
  en la posición mapeada (`mapResult().deletedAfter` no sirve: también marca una inserción pura en esa
  posición, p. ej. escribir justo tras el `(`). Así un `)` escrito a mano, pegado o restaurado por undo
  nunca se salta ni se borra, ni tampoco uno cuyo `(` se haya borrado (`ab(|)` → `Supr` sobre el `(`
  → `ab|)` → teclear `)` da `ab))`).
- Backspace va por `addKeyboardShortcuts` con `priority: 200` (por encima del keymap core, prioridad
  100); solo actúa dentro de un par vacío autoinsertado.
- Aplica **en todas partes**, también bloques de código y código inline (donde más se usan los
  paréntesis). No actúa durante composición IME (`view.composing`); con Ctrl/Meta no llega
  `handleTextInput`. No choca con el `/` de `SlashCommands`.
- **Input rules:** el plugin de input rules de TipTap va **siempre antes** que cualquier plugin de
  extensión en `handleTextInput`. Ninguna regla termina en `(`, pero la de imagen (`![alt](src)`)
  termina en `)`: al teclear ese `)` delante del autoinsertado, la regla se lo come antes de que
  nuestro salto actúe y dejaría el `)` colgando tras la imagen. `dropClosedByInputRule`
  (`appendTransaction`) lo borra: detecta la transacción de la regla por su meta (clave = el plugin
  con `spec.isInputRules`, `text: ')'`). Al ser transacción anexada, el historial la agrupa con la
  regla (un `Ctrl+Z`). Efecto lateral menor: como la transacción anexada cambia el doc, el estado del
  plugin de input rules se resetea y **Backspace ya no revierte la imagen** a texto (`undoInputRule`)
  en ese caso; `Ctrl+Z` sí.

## Editor: fragmentos (botón partido del toolbar + menú `/`)
Contenido reutilizable que el usuario configura y se inserta en el cursor desde el toolbar
(`Editor/SnippetsButton.tsx` + `SnippetsModal.tsx`; lógica pura en `lib/snippets.ts`, tests en
`tests/lib/snippets.test.ts` y `tests/lib/snippetInsert.test.ts`). Persistencia en `snippets.json`
(ver `architecture.md`); UX en la skill `noteflow-features`.
- **Variables:** `{date:FORMATO}`, `{time:FORMATO}` y `{datetime:FORMATO}` formatean **el mismo
  instante** (el del clic); solo cambia el formato por defecto sin `:FORMATO` (o con `{date:}` vacío):
  `DD-MM-YYYY`, `HH:mm`, `DD-MM-YYYY HH:mm`. Cualquier otra `{…}` se deja tal cual (no hay escape: el
  único caso afectado es querer escribir literalmente `{date}`). El formato no puede contener llaves.
- **Formato estilo moment/dayjs con tokenizador propio** (`formatDateToken`), no los tokens de date-fns
  (donde `dd`, `D` o `YYYY` significan otra cosa): `YYYY YY MMMM MMM MM M DD D dddd ddd HH H hh h mm m
  ss s A a`, texto literal entre `[corchetes]`, cualquier otro carácter se copia. Coincidencia más
  larga primero. `yyyy`/`yy` en minúscula se aceptan como alias del año (`y` no significa nada más
  aquí). **`MM` = mes, `mm` = minutos**: la leyenda del modal lo avisa y la vista previa en vivo lo hace
  evidente ("dddd-mm-yy" da minutos).
- **Nombres de día/mes = tablas estáticas EN/ES** por idioma de la UI (`languageStore.lang`), no
  `Intl.DateTimeFormat`: la salida debe ser idéntica en cualquier build de ICU (los meses cortos en
  español varían entre "sept"/"sep" y con o sin punto) y testeable. Español en minúscula ("sábado,
  7 de noviembre"); AM/PM igual en los dos idiomas.
- **Inserción** (`snippetCommands.ts`): el texto expandido sigue el mismo camino que pegar markdown
  (`htmlFromMarkdown` → `DOMParser.parseSlice` → `replaceSelection`), así encabezados, listas y
  checkboxes se renderizan. Una sola línea sin sintaxis de bloque (`isInlineSnippet`) entra como
  **slice inline abierto** — se une al texto del cursor en vez de partir el párrafo — conservando los
  espacios de los bordes, que el parseo recorta. Un fragmento de bloques que acaba en línea en blanco
  añade un párrafo vacío final para que el caret quede debajo (p. ej. bajo el encabezado del diario).
  Dentro de un bloque de código entra como texto plano (misma regla que el pegado). El toolbar no existe
  en Modo texto (`isRawMode`) ni en solo lectura/stickies, así que no hay rama para el textarea crudo.
- **También en el menú `/`** (`SlashCommands.ts`): tras los comandos integrados, bajo un encabezado
  *Snippets* (no es item: ↑/↓ solo recorren `items`) y con el icono `Stamp` del toolbar, van los
  fragmentos en el orden configurado. Lógica pura en `lib/slashItems.ts` (`filterSlashItems` = la regla
  de filtro de siempre: subcadena del título o keyword que empieza por la consulta;
  `snippetSlashEntries`), tests en `tests/lib/slashItems.test.ts`. Filtran por nombre (contenido del
  usuario, sin traducir) y con las keywords sin traducir `snippets`/`fragmentos` (`/snippet`,
  `/fragmento` listan todos en cualquier idioma). Los de contenido en blanco se omiten; sin nombre
  muestran *Untitled snippet*. La descripción es `snippetPreviewLine` en el momento de abrir y la
  inserción reexpande con `new Date()` y llama al mismo `insertSnippet` que el botón (por eso su tipo
  `Editor` es el de `@tiptap/core`). La lista y el idioma se leen de los stores en cada pulsación, y la
  extensión hace `ensureLoaded()` en su `onCreate`: el botón del toolbar es configurable y puede estar
  oculto, así que no se depende de que monte. `SlashCommandItem.id` es la key de React (los títulos se
  repiten: dos fragmentos con el mismo nombre, o uno llamado como un comando). El popup tiene
  `max-height` con scroll y la selección se mantiene visible. Como todo `/`, solo en Modo markdown.
- **Modal portalizado dentro del árbol del editor:** los eventos React burbujean igualmente hasta
  `Editor.tsx`/`NoteEditor.tsx` (pegado de imágenes, atajos del panel), así que la
  raíz del modal para `keydown`/`paste`/`drop` y lleva `OWN_KEYS_PROPS`; Escape va por un listener de
  `window` en captura.
- **Sin siembra inicial:** con la lista vacía el clic principal abre el modal, con las sugerencias a la
  vista. Sembrar "Fecha de hoy" duplicaría la entrada al fusionar dos dispositivos (ids distintos) y
  volvería tras borrarla. Las sugerencias se copian en el idioma actual al añadirlas (nombre y textos
  internos como "Asistentes"); luego son contenido del usuario.
- **Autoguardado** (`snippetsStore`): cambios estructurales (añadir, borrar, reordenar, por defecto) se
  escriben al instante; lo tecleado en el modal con debounce de 400 ms y `flush()` al cerrar.
  **Merge al recargar** (`snippets-updated` o pull): manda la lista de disco (orden, altas, bajas, por
  defecto — lo estructural ya se escribió al instante) y encima se re-aplican solo los campos
  `name`/`content` tecleados aún sin escribir (`pendingEdits` → `applyPendingEdits`, puro y testeado; una
  edición de un fragmento borrado en otro lado se descarta); la escritura con debounce pendiente guarda
  luego ese resultado fusionado. Nunca al revés: descartar el reload y escribir la lista local pisaría (y
  subiría) los cambios de la otra ventana o del remoto. Cada patch se borra de `pendingEdits` solo cuando
  su escritura aterriza, y una lectura que se solapa con una escritura propia (podría ser anterior a ella)
  se descarta y se repite al terminar las escrituras. `snippets:set` en main ignora un payload que no sea
  array (no vacía el fichero). El store se carga perezosamente con el primer editor rich que se crea
  en la ventana (`onCreate` de `SlashCommands`: ventana principal, de sección y stickies) o con el botón
  del toolbar, lo que llegue antes, y esa primera carga se suscribe a `snippets-updated` y al
  `notes-updated` sin ruta de los pulls.

## Búsqueda en nota (Ctrl+F): el match activo se centra
Al escribir la consulta / cambiar mayúsculas (si hay match) y en cada next/prev, el match activo queda
**centrado verticalmente** en el área de scroll del editor (el navegador clampa al principio/final).
- **Rich** (`InNoteSearchBar.tsx`): `centerInScroller` mide el `.nf-search-match-active` (decoración
  de ProseMirror o `<span>` pintado por un tablero kanban) contra el scroller que expone
  `EditorHandle.getScrollContainer()` y ajusta su `scrollTop`; los scrollers horizontales intermedios
  (`.kanban-scroll`, `pre` de código) se desplazan lo justo para mostrarlo. Se hace a mano, en un rAF
  (el tablero pinta el activo vía React), y **sin `scrollIntoView()`**, que también movería ancestros
  `overflow: hidden`. El `tr.scrollIntoView()` de `selectMatch` no sirve: el foco está en el input y
  solo llevaría el match al borde.
- **Raw** (`RawNoteSearchBar.tsx`): el resaltado es un **div espejo** (`position: absolute`, texto
  transparente, `<mark>`s en los offsets del match) bajo el `<textarea>` transparente. La posición del
  match se **mide** en el espejo (`offsetTop`/`offsetHeight` del `<mark>` activo; el espejo es su
  `offsetParent`, mismo espacio que `textarea.scrollTop`) en un `useLayoutEffect` tras regenerar su
  HTML — nada de contar `\n` × alto de línea, que falla con líneas que hacen wrap. Para que el espejo
  haga wrap igual que el textarea: copia sus estilos de texto/padding/borde, suma el **ancho del
  scrollbar** del textarea a su `padding-right` (el espejo es `overflow: hidden` y no lo tiene) y
  termina en un `\u200b` (un `\n` final crea línea en el textarea pero no en un div `pre-wrap`).
  Re-casar tras editar el texto **no** salta al primer match: solo una consulta/case nuevos lo hacen.
