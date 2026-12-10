# Bloque de dibujo (Excalidraw)

## Bloque de dibujo (Excalidraw)

Dibujos dentro de la nota: formato en disco (`.agents/context/editor/drawing.md` § "Bloque de dibujo"), vista previa en el
editor, lienzo de Excalidraw a pantalla completa y `/draw`. Producto/UX en la skill `noteflow-features`.
La IA: `.agents/context/ai/editor-chat.md` § «Dibujos y la IA». **Pendiente:** miniatura (imagen) en las vistas de solo lectura, exportar
a PNG/SVG y salida colapsada en el CLI. La app móvil ya muestra las escenas en modo de solo lectura.

- **Formato + round-trip (`src/lib/drawing/drawingBlock.ts`, puro, sin importar Excalidraw):** bloque
  `<!-- drawing -->` + un fence `mermaid` (fuente) o `excalidraw` (escena, un elemento JSON por línea,
  canónica) + `<!-- /drawing -->`. En `markdownHtml.ts` es la **primera** pre-pasada
  (`isolateDrawingBlocks`, sobre el texto crudo, antes de `isolateCodeFences`): el dibujo es dueño de su
  fence, y la pasada de fences lo partiría en comentario / código / comentario. Cada dibujo válido se
  sustituye por una línea-ranura (`\x00drawing:N\x00`; el prefijo se elige en cada parse para que ninguna
  línea del propio texto pueda pasar por ranura; el bloque parseado queda en `drawingSlots`) que
  las pasadas siguientes (fences, kanban, corte en bloques) llevan como bloque opaco; `pairFences` /
  `fenceBlockEnd` (extraídas de `isolateCodeFences`) deciden qué líneas son código, y se recalculan tras
  sacar cada dibujo. Un marcador dentro de un bloque de código — también el bloque de un fence que nunca
  se cierra, que se pinta como código hasta su final —, de una cita o en modo `plain` no es un dibujo. HTML intermedio: `div[data-type="drawing"]` con `data-kind`, `data-attrs` y `data-body` (el
  contenido del fence; fuente de verdad de la vuelta) y un `<pre data-drawing-fallback>` con
  `drawingText` que nunca se lee de vuelta. **Inválido = no se toca** (`parseDrawingMarkdown` → `null`): la
  región se pinta y se guarda como antes de existir el bloque. Tests: `tests/lib/drawingBlock.test.ts`
  (incluye la fusión con `mergeSectionText`) y `drawingEditorRoundTrip.test.ts` (esquema real).
- **Nodo + NodeView (`components/Editor/DrawingBlock.ts`, `DrawingBlockView.tsx`, `drawingCommands.ts`):**
  átomo `topBlock` (fuera del esquema `plain`) cuyo único atributo `drawing` es `{ kind, attrs, body }`
  (`body` = contenido del fence). Sin el nodo, ProseMirror descartaría el `div` y el guardado borraría el
  dibujo. Todo cambio es UN `updateAttributes` / `deleteNode` sobre el nodo **vivo** (`getPos()` +
  `doc.nodeAt`, nunca un cierre viejo) → una transacción, deshacible, que autoguarda. Un clic selecciona
  (`.drawing-node.is-selected`, borde de acento); `Ctrl/Cmd+Enter` con el nodo seleccionado y la inserción
  llegan a la vista por un evento DOM en su contenedor (`DRAWING_EDIT_EVENT`). **`Enter` (y `Shift+Enter`)
  con el dibujo seleccionado es una línea nueva DEBAJO** (`newLineBelowAtom` (`selectedAtom.ts`) → `caretBesideBlock(…,
  'after', '', true)` + `closeHistory`): una nota que empieza por un dibujo se abre con él seleccionado
  (`focus('start')` da `NodeSelection` sobre el primer átomo) y Enter tiene que dejar escribir. Antes Enter
  abría el lienzo; el `Enter` propio del editor (`createParagraphNear`) pondría el párrafo ENCIMA de un
  dibujo inicial seguido de más contenido, y su `Shift/Mod+Enter` (salto de línea) sustituiría el dibujo: por eso los tres se
  consumen siempre con un dibujo seleccionado (también en solo lectura, sin cambiar nada). `stopEvent` solo retiene los
  eventos de `[data-drawing-interactive]` (botón Editar, asa de alto).
  **Un dibujo seleccionado nunca se sustituye al teclear** (`keepSelectedAtomProps` de `selectedAtom.ts`, en
  el plugin `drawingBlockGuard` del nodo; el divider usa el mismo, ver «Editor: dividers»): por
  defecto ProseMirror reemplaza el nodo de una selección de nodo por lo que se escribe o se pega — con un
  dibujo al final de la sección, escribir lo borraba. El guard crea un párrafo justo debajo
  (`caretBesideBlock`; reutiliza uno vacío que ya hubiera) y **mueve ahí la selección** solo en los
  eventos que con seguridad van a insertar algo, y deja que la entrada siga desde ahí; solo Backspace /
  Supr borran el dibujo:
  - `handleKeyPress`, con **la misma condición con la que ProseMirror escribe** (`editHandlers.keypress`
    de `prosemirror-view`): PM solo llama a `handleKeyPress` si hay `charCode` y no es Ctrl sin Alt (ni
    Cmd en macOS), y con una selección de nodo **escribe él mismo el carácter** salvo que sea un salto de
    línea. ⚠️ No excluir `Alt`: Option+tecla en macOS (`altKey` sin `ctrlKey`) y AltGr escriben
    `[ ] { } # @ | ~`; excluirlo no evitaba la escritura, solo que la selección se moviera antes, y la
    tecla que completaba una input rule volvía a llevarse el dibujo.
  - `paste` con `text/plain` o `text/html` **no vacíos** (un pegado vacío no toca nada).
  - `compositionstart` (IME).

  ⚠️ No basta con `handleTextInput`: el plugin de **input rules de TipTap va siempre primero** en esa
  cadena y, con una selección de nodo, toma el texto de los bloques de ARRIBA como «texto antes del
  cursor»: una tecla que completa una regla (`*` tras «see *note», `#` + espacio…) sustituía ese rango y
  el dibujo con él. Con el cursor ya en su propio párrafo, las reglas solo ven ese párrafo (y siguen
  funcionando: `- ` crea una lista debajo).
  **No hay párrafo «temporal».** Crear el párrafo es una edición normal: una transacción raíz con
  `docChanged` (TipTap emite `update` → `onUpdate` guarda: lo guardado es siempre lo que muestra el
  editor) y **dentro del historial**, abriendo grupo propio (`closeHistory`) al que se une la entrada que
  sigue — **un solo Ctrl+Z** quita el texto y el párrafo. Nada lo retira después: ni temporizadores ni
  `appendTransaction`. Se probaron y descartaron los dos: un `setTimeout` restauraba la selección de
  nodo antes de que llegara una imagen leída de forma asíncrona (la imagen sustituía al dibujo), y una
  retirada por `appendTransaction` colgada de una transacción de solo selección **no emite `update`**
  (TipTap solo lo emite si la transacción raíz cambia el documento): el markdown guardado se quedaba con
  el párrafo que el editor ya no tenía. Una composición cancelada puede dejar un párrafo vacío: aceptado
  (se deshace; al final de la sección no se serializa).
  **Inserciones que no vienen de la entrada de ProseMirror** (regla general): antes de insertar sobre la
  selección hay que salir del dibujo o divider seleccionado — `leaveSelectedAtom(editor)` o, dentro de una
  transacción / comando, `stepOffSelectedAtom(tr)` (`selectedAtom.ts`). Lo hacen
  `insertImageFiles` (`Editor.tsx`: imágenes pegadas o soltadas, que se leen de forma asíncrona y por eso
  no pasan por el guard), `insertSnippet` (`snippetCommands.ts`) e `insertSectionRelation`
  (`SectionRelation.ts`). El guard no actúa con el editor en solo lectura. Tests sobre el editor real
  (input rules e historial cargados, eventos `update` contados y markdown emitido comparado con el del
  editor) en `tests/lib/drawingSelectionGuard.test.ts`. **Bordes de la
  sección:** con el dibujo seleccionado, ↓/→ al final del documento y ↑/← al principio crean el párrafo
  que falta; `Ctrl+End` / `Ctrl+Home` pasan al otro lado de un dibujo final / inicial. Ese párrafo también
  es una edición normal y se queda; como un párrafo vacío inicial o final no se serializa, navegar no
  cambia el markdown guardado (test). Tras «Hecho» de un
  dibujo recién insertado el cursor queda en el párrafo de debajo, no en el nodo. La tarjeta no es texto
  seleccionable (`user-select: none` y `::selection` transparente: el tinte de selección del editor se
  pintaba detrás del texto del SVG con el nodo seleccionado). ⚠️ El **kanban** tiene el mismo reemplazo al
  teclear con el tablero seleccionado por su asa, también con teclas que completan una input rule
  (comprobado sobre el esquema real; sin tocar en esta rama), y su `Shift/Mod+Enter` con el tablero
  seleccionado también lo sustituye por un salto de línea (`setHardBreak` reemplaza la `NodeSelection`).
- **Vista previa (`lib/drawing/drawingPreview.ts`):** SVG **inline** del exportador de Excalidraw
  (`exportToSvg` con `skipInliningFonts`), generado al mostrarse — nada se guarda en la nota. El chunk de
  Excalidraw (y Mermaid, en un bloque fuente) solo se pide cuando el bloque entra en pantalla
  (`IntersectionObserver`, margen 200 px) y **nunca en una sticky** (`getWindowRole()`); hasta entonces, y
  si falla, la tarjeta muestra `drawingText`. Caché por contenido (`tema + kind + body`, 40 entradas): ni
  el scroll, ni cambiar de sección, ni deshacer regeneran. Al SVG se le quitan `href` de los `<a>`,
  `script`, `foreignObject` e `iframe` antes de insertarlo (un clic en un `<a>` navegaría la ventana).
  **Fuentes:** como el SVG no las incrusta, el documento registra las caras de Excalidraw con la API
  `FontFace` (carga perezosa por subconjunto) desde `lib/drawing/excalidrawFontFaces.ts`, tabla
  **generada** del propio paquete (`node scripts/gen-excalidraw-font-faces.cjs`; familia, fichero, peso y
  `unicode-range`). `tests/lib/excalidrawFontFaces.test.ts` falla si la tabla no corresponde a la versión
  instalada: regenerarla al subir Excalidraw.
- **Tamaño de la tarjeta (`lib/drawing/drawingSize.ts`, puro y testeado):** atributos `width` / `height` del
  marcador, en px. **Ancho = la regla de las imágenes** (`ResizableImage.tsx` + «Image breakout» de
  `index.css`, mismas variables `--pm-pad-*` y `100cqw`): sin `width` la tarjeta es la columna de lectura;
  con él (`.drawing-card.is-sized`, `--drawing-w`) queda alineada a la izquierda mientras cabe en la
  columna y, al superarla en «ancho legible», crece **centrada** sobre ella —mitad por cada lado, hacia
  los márgenes— hasta el ancho de contenido del editor. Fuera de `.editor-readable` (ancho completo) se
  limita a su columna. Una ventana más estrecha que el `width` guardado solo lo recorta en pantalla
  (`min()` en CSS): el atributo no se reescribe. Asas: una en cada lado (`drawingWidthFromDrag` replica
  la geometría del CSS para que el asa siga al cursor; doble clic = quitar `width`) y la inferior para el
  alto. Un arrastre solo cambia estado local: **una transacción al soltar** (un Ctrl+Z; `pointercancel`
  termina el arrastre igual que `pointerup`), y el SVG no se regenera (su caché es por contenido). Un
  tamaño escrito a mano de otra forma (`width=900`, `WIDTH="900"`) se lee igual y, al redimensionar, se
  sustituye por la forma canónica: el marcador nunca queda con dos `width`. Alto: con `height`, fijo; sin él y sin `width`, el propio del
  dibujo hasta 360 px; sin él y con `width`, sigue la proporción del dibujo (`aspect-ratio`), así una
  tarjeta más ancha muestra el dibujo más grande. Sticky y vistas de solo lectura no cambian.
- **Insertar:** `/draw` y el botón «Insert drawing» del toolbar (`EditorToolbar.tsx`, tras el del kanban)
  llaman al mismo `insertDrawing`. El botón solo existe donde hay nodo de dibujo en el esquema (no en
  notas vinculadas) y un lienzo en la ventana (`drawingEditorStore.available`: no en sticky); en modo
  texto no hay toolbar.
- **Lienzo (`components/Drawing/DrawingOverlay.tsx` + `DrawingOverlayHost.tsx` + `stores/drawingEditorStore.ts`):**
  la vista del nodo y el overlay viven en árboles React distintos; el store guarda UNA sesión
  (`edit()` devuelve una promesa que resuelve al cerrar). El host se monta en `MainApp` (no sticky) y en
  `SectionWindowApp`; `available` dice si esta ventana puede editar (si no, no hay botón ni `/draw`).
  - **Carga:** siempre por `restoreScene` (el `restore` de Excalidraw) → `initialData`; nunca
    `updateScene` con elementos crudos. `refreshDimensions` solo si hay un texto sin tamaño.
  - **«Hecho» escribe solo si el usuario cambió la escena.** Excalidraw toca una escena por el mero hecho
    de cargarla (texto re-medido al llegar su fuente, flechas enlazadas re-encaminadas), así que la
    referencia NO es el texto guardado: es la escena tal como está en la **primera acción del usuario**
    sobre el lienzo (`pointerdown` / `keydown` / pegar / soltar, en captura). Sin acción → no se escribe;
    acción que deja la escena igual (clic, seleccionar) → tampoco. Así abrir y cerrar no cambia ni un
    byte ni canoniza un bloque escrito a mano. Verificado en la app real (fichero y `mtime` intactos).
  - **Mermaid:** se convierte en memoria; sin cambios sigue siendo fuente byte a byte; con cambios pasa a
    `excalidraw` conservando los atributos (el overlay lo avisa). Si la conversión da una **imagen**
    (gantt, pie, mindmap, journey, gitGraph, timeline) no se abre el lienzo: se explica en la tarjeta.
    **Textos de las etiquetas:** el conversor copia el label tal cual, así que un `<br>` (`<br/>`,
    `<br />`, el salto de línea estándar de Mermaid, que la IA usa a menudo) saldría literal.
    `mermaidToScene` (`lib/drawing/drawingScene.ts`, única ruta: vista previa y lienzo) pasa los
    esqueletos por `normalizeMermaidSkeletonTexts` (`lib/drawing/mermaidLabels.ts`, puro, testeado)
    **antes** de `convertToExcalidrawElements` (el texto se mide ya con sus saltos): solo toca `text` /
    `label.text`, nunca la fuente; `<br>` → `\n` y decodifica en una pasada `&amp; &lt; &gt; &quot;
    &apos; &nbsp;` y `&#n;`/`&#xh;` (nombres desconocidos y otras etiquetas como `<b>` quedan tal cual).
    **Palabras partidas:** Mermaid dimensiona cada nodo con SU fuente y Excalidraw escribe la etiqueta en
    Excalifont (más ancha) y parte por caracteres la palabra que no cabe («Decis/ion»). `fitMermaidLabels`
    (mismo módulo) mide cada palabra con canvas `measureText` en la fuente de la etiqueta (`labelMeasurer`
    en `drawingScene.ts`) y, con la anchura que Excalidraw da al texto en cada forma (`labelMaxWidth`, su
    `getBoundTextMaxWidth`: rect − 10, rombo /2 − 10, elipse ·√2/2 − 10), baja la letra (hasta 3/4, nunca
    < 12 px) y si no basta ensancha la forma alrededor de su centro. Las etiquetas de flecha no se tocan.
    **Tipos imagen (pie, gantt…):** el conversor da la imagen al tamaño medido en su render fuera de
    pantalla, que puede salir mucho menor que el diagrama (texto diminuto): `fitMermaidPictures` la pone
    al tamaño de su `viewBox` si es mayor. Y como el export oscuro de Excalidraw invierte todo el SVG
    pero NO revierte las imágenes SVG (sí las raster), en tema oscuro `drawingPreview` los vuelve a
    convertir con `theme: 'dark'` de Mermaid y los exporta sin invertir. `mermaidToScene` pasa siempre
    `theme` (`'default'` si no) porque Mermaid conserva el último `initialize`.
    **Mermaid inválido:** la tarjeta enseña el error; *Edit* sale `aria-disabled` (no `disabled`: así
    conserva el tooltip con el motivo) y `edit()` no hace nada (doble clic, `Ctrl+Enter`).
    **Arrastrar el dibujo:** aunque el nodo es `draggable: false`, ProseMirror hace arrastrable un nodo
    con NodeSelection, así que un dibujo seleccionado **se puede mover** arrastrándolo (un paso de
    deshacer). Soltarlo en su sitio hacía un movimiento (borrar + insertar) que no cambia nada pero
    dejaba un paso de deshacer vacío: el plugin `drawingBlockGuard` (`DrawingBlock.ts`) lo descarta con
    `filterTransaction` (`isNoopDrop`: `uiEvent` `drop` con el documento igual). TipTap aún emite
    `update` de esa transacción descartada, pero el texto es el mismo y `needsSave` no escribe. No se
    cancela `dragstart` (eso impedía mover el dibujo). Un arrastre de las asas de ancho que acaba en el
    ancho de partida tampoco escribe nada.
  - **Bloque vacío:** solo se elimina el bloque **recién insertado en esa sesión** (`/draw` cerrado sin
    dibujar) o uno que el usuario vació y guardó; cancelar sobre un bloque vacío que ya existía (escrito
    por el CLI o la IA) no lo toca.
  - **El trabajo del lienzo nunca se pierde en silencio** (`stores/drawingEditorStore.ts`,
    `lib/drawing/drawingReplace.ts`). El `<Editor>` lleva `key` por nota+sección, así que cualquier cosa
    que cambie lo que hay en pantalla (bandeja → nota nueva, abrir un archivo vinculado, archivar, un
    pull, la IA) desmonta el NodeView con el lienzo abierto; y `replaceDocKeepingSelection` puede dejar
    OTRO dibujo en esa posición. Por eso la sesión guarda su destino **por identidad** (`DrawingTarget`:
    nota, sección, el bloque tal como se abrió y su ordinal entre idénticos — el editor se lo da al nodo
    en `editor.storage.drawingBlock.target`) y «Hecho» sigue este orden: (1) si el nodo vivo sigue siendo
    el bloque abierto (`kind` + `body`; los **atributos no son identidad**: redimensionado mientras tanto
    desde otra ventana sigue siendo el mismo dibujo, y lo que se escribe conserva los `attrs` que el
    bloque tiene AHORA, por las tres vías) → `updateAttributes` (una transacción: un solo Ctrl+Z); (2) si no, se escribe en la sección a través del store (`writeDrawingToSection` →
    `replaceDrawing` sobre el markdown, tras `flushPendingEdits`), que solo sustituye el bloque que sigue
    siendo el abierto; (3) si ya no existe o cambió, **se pregunta** (`saveDrawingElsewhere` → `ask`):
    insertarlo como bloque nuevo al final de su sección, o —si la sección ya no existe— copiar su
    markdown; si la escritura a disco **falla**, reintentar o copiar; si falla el portapapeles, se dice.
    Solo un «descartar» explícito lo pierde; nunca se pisa lo que hay. Al cerrar o recargar la ventana con el lienzo abierto y
    cambios (`beforeunload`: cierre del SO, salir, reinicio por actualización) `flushOpenDrawing` lo vuelca
    por la vía (2) —y como bloque nuevo si el original cambió, o si quedaba una de esas preguntas sin
    responder—, igual de «mejor esfuerzo» que el resto de guardados pendientes de `App.tsx` (en una nota
    cifrada puede no llegar: la escritura espera antes al cifrado).
  - **Sin entrada hasta que las fuentes están:** Excalidraw re-mide un texto cuando llega su fuente; si la
    primera acción del usuario fuese anterior, la referencia tendría las medidas viejas y «Hecho»
    escribiría sin cambios reales. El lienzo se muestra pero no acepta puntero ni teclas hasta cargar las
    fuentes de la escena (`data-drawing-ready`).
  - **Imágenes del portapapeles:** Excalidraw procesa el pegado y el bloque guarda los datos de las imágenes
    que siguen en uso. «Hecho» espera a que el elemento nuevo tenga su `fileId`. Se sigue bloqueando soltar
    ficheros porque Excalidraw puede reemplazar la escena completa desde uno, incluso desde un PNG.
  - **Diálogos de Excalidraw** (Help, confirmación de «Clear canvas», su paleta): se montan en `<body>`,
    fuera del overlay. La trampa de foco los cuenta como parte del lienzo (`.excalidraw-modal-container`)
    y `drawing.css` les da los mismos tokens del tema.
  - **Lo que Excalidraw 0.18 no deja quitar por props** (librería, diálogo Mermaid/IA, diálogos de
    exportar, herramientas incrustar-web / marco de IA) se deshace en `onChange` en cuanto aparece
    en su estado (`closeForbiddenUi`), lo abra el menú, un atajo o su paleta de comandos; `drawing.css`
    solo oculta los disparadores. `validateEmbeddable={false}`, `aiEnabled={false}`, y `onLinkOpen`
    encamina los hipervínculos de elementos por `window.noteflow.openUrl`.
  - **Estado guardado:** `viewBackgroundColor` siempre; la rejilla solo si está activa.
- **Teclado:** `claimKeys()` (`lib/keyScope.ts`) — mientras el overlay está abierto `ownsKeys()` es `true`
  para cualquier destino, también `<body>`; lo respetan los atajos de captura (`App.tsx`,
  `SectionWindowApp`, `NoteEditor` Ctrl+Tab, `ContentView`) y el `Supr` = «borrar nota» de `NoteEditor`
  (listener de `window` que antes no lo miraba). El overlay devuelve el foco al lienzo si sale de él
  (`focusin`). `Ctrl+Shift+Enter` = Hecho; `Esc` es de Excalidraw. También consultan `ownsKeys` el Esc de
  `CommandPalette`, `SettingsModal` y `VersionHistoryPanel` y el Ctrl+A de `NoteOverview` (pueden quedar
  montados detrás del lienzo si la pantalla cambia con él abierto). Un listener nuevo de `window` que
  actúe con teclas sueltas debe consultar `ownsKeys`.
- **Ninguna ventana muestra contenido remoto (`electron/navigationGuard.ts` + `main.ts`,
  `web-contents-created`):** `setWindowOpenHandler` siempre deniega (y abre en el navegador del sistema
  solo `https:`, la misma regla que `app:open-url`); `will-navigate` cancela todo lo que no sea el mismo
  documento (recarga o cambio de hash). Cubre el Help de Excalidraw, sus enlaces y cualquier `<a href>`
  en HTML renderizado; los enlaces del editor siguen yendo por `openUrl`. Testeado
  (`tests/electron/navigationGuard.test.ts`) y comprobado en la app.
- **Otras ventanas:** sticky → la tarjeta con el texto del dibujo, sin vista previa ni edición (no carga
  Excalidraw). Vistas de solo lectura (`htmlFromMarkdown` + `innerHTML`: vista de nota, hover card, vista
  de contenido, historial, chat) → el `<pre data-drawing-fallback>` con `drawingText`, con borde
  discontinuo y un lápiz delante (`index.css`, `content: "\270E"` — el escape CSS, no el carácter). Ventana de sección → igual que la principal.
- **El dibujo como texto (`lib/drawing/drawingCollapse.ts`, espejo `electron/drawingText.ts`):** todo lo
  que lee el markdown de una sección sin renderizarlo ve lo que el dibujo DICE, nunca el JSON de la
  escena. `collapseDrawings(md, 'text')` (una línea `etiqueta · etiqueta ; A → B`) alimenta el índice de
  búsqueda global (`searchUtils.getNoteSearchIndex`, el único sitio donde se construye el texto buscable:
  sidebar, paleta, vista de contenido) y el recuento de palabras (`markdownTextStats`, en una línea que
  no puede pasar por tarea); `stripDrawings` deja los dibujos fuera de los tags (`extractTags` y su
  espejo en `electron/ai/llm/tools.ts`: una escena está llena de colores `#e03131`); las alarmas leen el
  markdown crudo, donde ninguna línea de un dibujo empieza por `- [ ]`. Búsqueda en la nota
  (`SearchHighlightExtension`): cuenta las coincidencias con `countDrawingMatches` (en las etiquetas de
  `drawingTextParts`; en las conexiones solo si ninguna etiqueta coincide, que repiten los nombres) y el bloque entero es
  el match (decoración de nodo `nf-search-match[-active]`, a la que la barra hace scroll). Los Mermaid
  son texto y no se colapsan. Recorte de previews (`clipHoldingImages`): cada dibujo se retiene tras una
  línea-ficha de `PREVIEW_DRAWING_CHARS` (400) para que el corte nunca caiga dentro (medio dibujo sería
  un bloque inválido: un bloque de código de JSON). El espejo de electron repite el reconocimiento del
  bloque y `drawingText`; `tests/lib/drawingCollapse.test.ts` compara ambos sobre documentos aleatorios.
- **Dependencias fijadas a versión exacta, en `devDependencies`:** `@excalidraw/excalidraw` 0.18.1 y
  `@excalidraw/mermaid-to-excalidraw` 2.2.2, más `overrides.mermaid = 11.12.1` en `package.json`. Van en
  `devDependencies` porque solo las usa el renderer (Vite las mete en `dist/`) y electron-builder copia al
  `app.asar` todo `node_modules` de producción: en `dependencies` añadían ~167 MB al instalador.
  ⚠️ El override no es decorativo: el conversor declara `mermaid ^11.12.1` y con el 11.17.x que
  resuelve npm los diagramas de clases, ER, estados y los flowcharts con `subgraph` dejan de salir como
  elementos editables (el conversor no encuentra sus nodos en el SVG y cae a una imagen, sin error
  visible). Al subir cualquiera de los tres, volver a comprobar los tipos.
- **Carga perezosa:** la única puerta al paquete es `loadExcalidraw()` (`src/lib/drawing/excalidrawAssets.ts`)
  y el `React.lazy` de `components/Drawing/DrawingOverlayHost.tsx` (montado en `MainApp` —no en sticky— y
  en `SectionWindowApp`). Nada de Excalidraw ni de Mermaid entra en el bundle inicial de ninguna ventana:
  la principal y la de sección lo cargan al mostrarse o editarse un dibujo; una sticky, nunca. No
  importarlo de forma estática desde código que cargue al arrancar.
- **Fuentes autoalojadas sin versionar binarios:** el plugin `noteflow:excalidraw-fonts` de
  `vite.config.ts` las sirve desde `node_modules` en dev (middleware `/excalidraw/fonts`) y las emite
  en `dist/excalidraw/fonts/**` al compilar (por tanto también en `npm run dist`). Sin Xiaolai (CJK,
  12,7 MB): el texto CJK cae a una fuente del sistema y deja errores `ERR_FILE_NOT_FOUND` en consola.
- **`window.EXCALIDRAW_ASSET_PATH` debe ser una URL absoluta** (`new URL('excalidraw/', location.href)`):
  Excalidraw resuelve las rutas que empiezan por `/` o `./` contra `location.origin`, que empaquetado
  es `file://` a secas (la raíz del disco). Hay que fijarlo **antes** de evaluar el módulo.
- **Fallback a CDN parcheado en build:** Excalidraw añade siempre `https://esm.sh/…` como última fuente
  de cada `FontFace`, sin opción para quitarlo. La CSP lo bloquea (no hay red), pero Chromium
  comprueba todas las fuentes al crear la cara: ~230 violaciones `font-src` al abrir el lienzo. El
  mismo plugin reescribe ese literal para que apunte a la ruta local (`transform`). **Garantía, solo en
  build de producción** (`generateBundle`): el build falla si la reescritura no se aplicó ninguna vez o si
  algún chunk emitido contiene `https://esm.sh/` — cubre que el literal cambie de forma, de módulo o
  aparezca otro. En dev (pre-bundle de Vite) la reescritura es de mejor esfuerzo y nada la comprueba.
- **CSP sin cambios.** Consecuencia conocida: `exportToSvg` con fuentes incrustadas funciona bajo
  `file://`, pero el recorte de glifos usa `new Function` (bloqueado por `script-src 'self'`) y su
  worker no arranca desde `file://`, así que incrusta el fichero de fuente entero y deja dos
  `console.error`. Con `skipInliningFonts` no hay errores ni se carga el chunk de recorte (1,8 MB).
  No añadir `'unsafe-eval'` por esto.
- **Tema:** `components/Drawing/drawing.css` mapea los tokens de Excalidraw (`--color-primary*`,
  `--island-bg-color`, `--color-surface-*`…) al tema activo; lienzo transparente sobre `--bg-editor`.
- **Pruebas automatizadas de la app:** se conduce la UI real con Playwright (`/draw`, doble clic,
  botones `[data-drawing-done]` / `[data-drawing-cancel]`); no hay ningún gancho de pruebas en el código.

## Bloque de dibujo (cuerpo de sección)
Como el kanban, vive en el Markdown de la sección (`src/lib/drawing/drawingBlock.ts`, integrado en
`lib/markdownHtml.ts`); **no** toca el frontmatter ni los tres espejos. Son dos marcadores de comentario
HTML en columna 0 alrededor de **un único code fence**, cuyo lenguaje dice la variante:

````
<!-- drawing -->
```mermaid
flowchart TD
  A[Idea] --> B{Worth it?}
```
<!-- /drawing -->
````

````
<!-- drawing height="320" -->
```excalidraw
{"type":"excalidraw","version":2,"appState":{"viewBackgroundColor":"transparent"}}
{"id":"a1","type":"rectangle","x":10,"y":20,"width":120,"height":60,"angle":0,"seed":1}
{"id":"a2","type":"text","x":20,"y":30,"width":40,"height":20,"containerId":"a1","text":"Idea"}
{"file":{"id":"f1","mimeType":"image/png","created":1,"dataURL":"data:image/png;base64,…"}}
```
<!-- /drawing -->
````

- **Fuente (`mermaid`):** el texto Mermaid tal cual (lo que escriben la IA y el CLI). Se conserva byte a
  byte, líneas en blanco incluidas — con una salvedad: un fuente que sea **una única línea en blanco** se
  guarda vacío (fence sin contenido).
- **Escena (`excalidraw`):** un objeto JSON **por línea**, para que el diff de git trabaje por elemento (la
  fusión del sync, `mergeSectionText`, la combina elemento a elemento por `id`). Serialización **canónica** (`serializeSceneBody`:
  la misma escena da siempre los mismos bytes):
  1. **Cabecera** `{"type":"excalidraw","version":2,"appState":{…}}`. `version` es la del formato: una
     cabecera con `version` **mayor que 2** NO es un dibujo para este build (el bloque se queda como texto,
     intacto) — así un cliente antiguo nunca reescribe un formato futuro. Sin `version` o con una menor,
     se lee. Del `appState` solo se guardan
     `gridModeEnabled`, `gridSize`, `gridStep` y `viewBackgroundColor` (los no nulos; sin ninguno se omite
     `appState`). Nada del estado de sesión (zoom, selección, herramienta…).
  2. **Una línea por elemento** no borrado, en el orden de la escena (orden Z). Claves: `id`, `type`, `x`,
     `y`, `width`, `height` y luego el resto en orden alfabético; objetos anidados con claves ordenadas.
     **Se omiten** `isDeleted`, `version`, `versionNonce` y `updated` (contabilidad de colaboración que
     Excalidraw regenera al cargar con `restoreElements`; así un elemento que vuelve a su sitio da la misma
     línea). `seed` e `index` sí se guardan. `boundElements: null` se escribe `[]` (es lo que Excalidraw
     deja al cargar; si no, la línea cambiaría solo por reabrir).
  3. **Una línea `{"file":{…}}` por imagen** que use algún elemento (`fileId`), ordenadas por id (su
     `dataURL` debe ser una URL `data:`; si no, el bloque es inválido), sin
     `lastRetrieved`. Las imágenes sin usar se descartan.
  - **Redondeo:** los enteros no se tocan; `x`, `y`, `width`, `height`, `points`, `gap` y `fontSize` a
    **2 decimales**; cualquier otro número fraccionario (ángulo en radianes, `focus`/`fixedPoint` de los
    enlaces, `pressures`, `lineHeight`…) a **4**.
- **Atributos del marcador de apertura:** cadena opaca `clave="valor"` conservada en el round-trip (misma
  sintaxis que el kanban: `getKanbanAttr`/`setKanbanAttr`). `height` = alto en px de la vista previa (80…1600;
  sin él, el alto propio del dibujo hasta 360 px, o el que dé su proporción si hay `width`). `width` = ancho
  en px de la tarjeta (160…4000; sin él, el de la columna de lectura; más ancho que la columna, sobresale
  centrada como las imágenes; en pantalla nunca pasa del ancho del editor, sin reescribir el atributo).
  Valores no numéricos o fuera de mínimo se ignoran. Ej.: `<!-- drawing width="900" height="320" -->`. Un marcador cuyos atributos contengan `-->` **no** es un
  marcador de apertura (el comentario HTML acabaría ahí): la región se queda como texto.
- **Longitud del fence:** tres backticks, o uno más que la línea de solo-backticks más larga del contenido
  (un Mermaid con una línea ` ``` ` no rompe el bloque). El fence se cierra en la primera línea formada solo
  por al menos tantos backticks como la de apertura.
- **Tolerado al leer** (y normalizado al guardar): líneas en blanco entre marcador y fence y entre líneas de
  la escena, CRLF, claves en cualquier orden, decimales de más, y un **documento Excalidraw entero** pegado
  en el fence (`{"type":"excalidraw","elements":[…],"files":{…}}`, en una o varias líneas).
- **Validez — si falla algo, NO es un dibujo** (`parseDrawingMarkdown` → `null`) y la región se pinta y se
  guarda exactamente como antes de existir el bloque (dos comentarios como texto y un bloque de código
  normal), sin reescribir nada: falta un marcador o el fence, hay texto entre marcador y fence, el lenguaje
  no es `mermaid`/`excalidraw`, marcador o fence indentados, atributos con `-->`; en una escena, cualquier
  línea que no sea un objeto JSON, sin cabecera, con otro `type` o con `version` > 2, elemento sin
  `id`/`type`, `id` repetido, línea desconocida;
  en una fuente, una línea de marca de conflicto de sync (`> ⚠…`). **Es la red de seguridad ante conflictos
  de sync de clientes con la fusión por líneas** (el móvil, versiones anteriores): si el bloque de conflicto
  cae dentro del fence, el dibujo pasa a ser texto con las dos versiones visibles, y al resolverlo a mano
  (también en modo texto) vuelve a ser un dibujo. La fusión por ítems nunca pone marcas dentro de un fence.
- **Dónde se lee:** solo en el nivel superior de la sección. No dentro de una cita ni de un bloque de
  código — incluido el bloque de un fence **sin cerrar**, que se pinta como código hasta su final: un dibujo
  pegado debajo (sin línea en blanco) sigue siendo código, como siempre —, ni en modo `plain` (notas vinculadas: se queda como texto y código). Sí en markdown pegado y en
  el chat de IA (`columnWidths: false`), igual que el kanban.
- **Fusión en el sync** (`mergeSectionText`, por ítems desde CLI 2.27.0; `sync.md` § "Modelo del sync"):
  un dibujo es **un bloque**. Si los dos lados lo cambiaron, se fusionan los atributos del marcador, la
  escena **elemento a elemento por `id`** (ediciones de elementos distintos, también contiguos, fusionan
  limpio) y una fuente Mermaid por líneas. El mismo elemento editado distinto en los dos lados es un choque:
  las **dos versiones enteras** del dibujo quedan entre marcas ⚠️ (fuera del fence: las dos siguen siendo
  dibujos). Dos dispositivos que crean un dibujo en el mismo punto dan **dos** bloques (antes, con la fusión
  por líneas, uno solo con los elementos de ambos superpuestos).
- **Cargar y guardar (editor):** una escena se carga SIEMPRE por el `restore` de Excalidraw
  (`lib/drawing/drawingScene.ts` → `restoreScene`), nunca con los elementos crudos; `refreshDimensions` solo
  si algún texto viene sin tamaño (escrito a mano: Excalidraw lo descartaría por invisible) — nunca para una
  escena que escribió Excalidraw, porque re-mediría el texto con las métricas de cada plataforma. El editor
  solo reescribe el bloque si el usuario cambió la escena (ver `.agents/context/editor/drawing.md` § «Bloque de dibujo»): abrir y
  cerrar no canoniza un bloque escrito a mano.
- **Texto legible:** `drawingText(block)` (fuente → el Mermaid; escena → etiquetas y conexiones «A → B»).
  De él salen el texto de respaldo del bloque, la búsqueda (en nota y global), el recuento de palabras y
  lo que ve la IA (`[drawing #n: …]`); los tags ignoran los dibujos enteros. Ver `patterns.md` § «Bloque
  de dibujo» → «El dibujo como texto» y `.agents/context/ai/editor-chat.md` § «Dibujos y la IA».
- **CLI:** no conoce el formato (lee y escribe el markdown tal cual); su skill explica cómo añadir un
  diagrama Mermaid y que un bloque `excalidraw` no se edita a mano.
- **Móvil:** aún no lo conoce. Su conversor (espejo antiguo de `markdownHtml.ts`) lo lee como párrafo +
  bloque de código + párrafo y, al guardar la sección, lo reescribe con una línea en blanco entre
  marcador y fence (el escritorio lo tolera y lo normaliza); un fence de 4+ backticks no lo conserva.
