# Bloque de dibujo (Excalidraw)

Dibujos dentro de la nota: formato en disco, vista previa en el editor, lienzo de Excalidraw a pantalla
completa y `/draw`. Producto y UX en la skill `noteflow-features`; lo que ve la IA en
`.agents/context/ai/editor-chat.md` § "Dibujos y la IA". Sin hacer: miniatura (imagen) en las vistas de
solo lectura, exportar a PNG/SVG y salida colapsada en el CLI.

- [Bloque de dibujo: formato en disco (cuerpo de sección)](#bloque-de-dibujo-formato-en-disco-cuerpo-de-sección)
- [Bloque de dibujo en el editor](#bloque-de-dibujo-en-el-editor)
- [Lienzo de Excalidraw](#lienzo-de-excalidraw)
- [Ventanas, vistas y texto](#ventanas-vistas-y-texto)
- [Dependencias y empaquetado](#dependencias-y-empaquetado)

## Bloque de dibujo: formato en disco (cuerpo de sección)

Contrato con el CLI y el móvil. Como el kanban, vive en el Markdown de la sección
(`src/lib/drawing/drawingBlock.ts`, integrado en `lib/markdownHtml.ts`); **no** toca el frontmatter ni los
tres espejos. Son dos marcadores de comentario HTML en columna 0 alrededor de **un único code fence**, cuyo
lenguaje dice la variante:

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

### Fuente (`mermaid`)

El texto Mermaid tal cual (lo que escriben la IA y el CLI), conservado byte a byte, líneas en blanco
incluidas, salvo un fuente que sea una única línea en blanco, que se guarda vacío.

### Escena (`excalidraw`)

Un objeto JSON **por línea**, para que el diff de git y la fusión del sync trabajen por elemento.
Serialización **canónica** (`serializeSceneBody`: la misma escena da siempre los mismos bytes):

1. **Cabecera** `{"type":"excalidraw","version":2,"appState":{…}}`. Una cabecera con `version` **mayor que
   2** no es un dibujo para este build (el bloque se queda como texto, intacto): así un cliente antiguo nunca
   reescribe un formato futuro. Sin `version` o con una menor, se lee. Del `appState` solo se guardan
   `gridModeEnabled`, `gridSize`, `gridStep` y `viewBackgroundColor` (los no nulos; sin ninguno se omite
   `appState`), nada del estado de sesión.
2. **Una línea por elemento** no borrado, en orden Z. Claves: `id`, `type`, `x`, `y`, `width`, `height` y el
   resto en orden alfabético; objetos anidados con claves ordenadas. **Se omiten** `isDeleted`, `version`,
   `versionNonce` y `updated` (contabilidad de colaboración que Excalidraw regenera al cargar; así un
   elemento que vuelve a su sitio da la misma línea). `seed` e `index` sí se guardan. `boundElements: null`
   se escribe `[]` (lo que Excalidraw deja al cargar; si no, la línea cambiaría solo por reabrir).
3. **Una línea `{"file":{…}}` por imagen** que use algún elemento (`fileId`), ordenadas por id, con `dataURL`
   obligatoriamente `data:` (si no, el bloque es inválido) y sin `lastRetrieved`. Las imágenes sin usar se
   descartan.

**Redondeo:** los enteros no se tocan; `x`, `y`, `width`, `height`, `points`, `gap` y `fontSize` a 2
decimales; cualquier otro número fraccionario (ángulos, `focus`/`fixedPoint`, `pressures`, `lineHeight`…) a 4.

### Atributos del marcador de apertura

Cadena opaca `clave="valor"` conservada en el round-trip (misma sintaxis que el kanban:
`getKanbanAttr`/`setKanbanAttr`). `height` = alto en px de la vista previa (80…1600; sin él, el alto propio
del dibujo hasta 360 px, o el que dé su proporción si hay `width`). `width` = ancho en px de la tarjeta
(160…4000; sin él, la columna de lectura; en pantalla nunca pasa del ancho del editor, sin reescribir el
atributo). Valores no numéricos o fuera de mínimo se ignoran. Ej.: `<!-- drawing width="900" height="320" -->`.
Un marcador cuyos atributos contengan `-->` **no** es de apertura (el comentario acabaría ahí).

### Longitud del fence

Tres backticks, o uno más que la línea de solo backticks más larga del contenido. Se cierra en la primera
línea formada solo por al menos tantos backticks como la de apertura.

### Tolerado al leer (y normalizado al guardar)

Líneas en blanco entre marcador y fence y entre líneas de la escena, CRLF, claves en cualquier orden,
decimales de más, y un **documento Excalidraw entero** pegado en el fence
(`{"type":"excalidraw","elements":[…],"files":{…}}`, en una o varias líneas).

### Validez: si falla algo, no es un dibujo

`parseDrawingMarkdown` → `null` y la región se pinta y se guarda exactamente como si el bloque no existiera
(dos comentarios como texto y un bloque de código), sin reescribir nada. Casos: falta un marcador o el
fence, hay texto entre marcador y fence, el lenguaje no es `mermaid`/`excalidraw`, marcador o fence
indentados, atributos con `-->`; en una escena, cualquier línea que no sea un objeto JSON, sin cabecera, con
otro `type` o `version` > 2, elemento sin `id`/`type`, `id` repetido o línea desconocida; en una fuente, una
línea de marca de conflicto de sync (`> ⚠…`).

Es la **red de seguridad ante conflictos de clientes con fusión por líneas**: si el bloque de conflicto cae
dentro del fence, el dibujo pasa a ser texto con las dos versiones visibles, y al resolverlo a mano (también
en modo texto) vuelve a ser un dibujo. La fusión por ítems nunca pone marcas dentro de un fence.

### Dónde se lee

Solo en el nivel superior de la sección. No dentro de una cita ni de un bloque de código (incluido el de un
fence sin cerrar, que se pinta como código hasta el final), ni en modo `plain` (notas vinculadas). Sí en
markdown pegado y en el chat de IA, igual que el kanban.

### Fusión en el sync

`mergeSectionText` (`.agents/context/sync.md` § "La fusión de una sección, por ítems"): un dibujo es **un bloque**. Si los dos
lados lo cambiaron, se fusionan los atributos del marcador, la escena **elemento a elemento por `id`**
(ediciones de elementos distintos, también contiguos, fusionan limpio) y una fuente Mermaid por líneas. El
mismo elemento editado distinto en los dos lados es un choque: las **dos versiones enteras** quedan entre
marcas ⚠️ fuera del fence (las dos siguen siendo dibujos). Dos dispositivos que crean un dibujo en el mismo
punto dan dos bloques.

### Cargar y guardar desde el editor

Una escena se carga siempre por el `restore` de Excalidraw (`lib/drawing/drawingScene.ts` → `restoreScene`),
nunca con los elementos crudos. `refreshDimensions` solo si algún texto viene sin tamaño (escrito a mano:
Excalidraw lo descartaría por invisible), nunca para una escena que escribió Excalidraw, porque re-mediría el
texto con las métricas de cada plataforma. El editor solo reescribe el bloque si el usuario cambió la escena
(§ "Carga y «Hecho»"): abrir y cerrar no canoniza un bloque escrito a mano.

### Texto legible

`drawingText(block)`: fuente → el Mermaid; escena → etiquetas y conexiones «A → B». De él salen el texto de
respaldo del bloque, la búsqueda, el recuento de palabras y lo que ve la IA (`[drawing #n: …]`); los tags
ignoran los dibujos enteros (§ "El dibujo como texto").

### CLI y móvil

- **CLI:** no dibuja ni edita escenas; lee y escribe el markdown tal cual. Sí reconoce el bloque en la
  fusión por ítems (`mergeDrawing`) y lo genera al embeber `![](x.excalidraw)` o `![](x.mmd)` en un informe
  de agente (`task finish`). Su skill explica cómo añadir un diagrama Mermaid y que un bloque `excalidraw`
  no se edita a mano.
- **Móvil:** muestra los dibujos en solo lectura con un nodo propio que guarda el markdown original del
  bloque (en noteflow-mobile, src/editor-web/extensions/DrawingBlock.ts).

## Bloque de dibujo en el editor

### Round-trip md↔html (`src/lib/drawing/drawingBlock.ts`, puro)

- En `markdownHtml.ts` es la **primera** pre-pasada (`isolateDrawingBlocks`, antes de `isolateCodeFences`):
  el dibujo es dueño de su fence, y la pasada de fences lo partiría en comentario / código / comentario.
- Cada dibujo válido se sustituye por una línea-ranura que las pasadas siguientes llevan como bloque opaco;
  el prefijo se elige en cada parse para que ninguna línea del texto pueda pasar por ranura. Qué líneas son
  código lo deciden `pairFences` / `fenceBlockEnd`, recalculadas tras sacar cada dibujo.
- HTML intermedio: `div[data-type="drawing"]` con `data-kind`, `data-attrs` y `data-body` (fuente de verdad
  de la vuelta) y un `<pre data-drawing-fallback>` con `drawingText` que nunca se lee de vuelta.
- Tests: `tests/lib/drawingBlock.test.ts` (incluye la fusión) y `drawingEditorRoundTrip.test.ts`.

### Nodo y vista (`DrawingBlock.ts`, `DrawingBlockView.tsx`, `drawingCommands.ts`)

- Átomo `topBlock` (fuera del esquema `plain`) con un único atributo `drawing = { kind, attrs, body }`. Sin
  el nodo, ProseMirror descartaría el `div` y el guardado borraría el dibujo.
- Todo cambio es **un** `updateAttributes` / `deleteNode` sobre el nodo vivo (`getPos()` + `doc.nodeAt`,
  nunca un cierre viejo): una transacción deshacible que autoguarda.
- `Ctrl/Cmd+Enter` con el nodo seleccionado y la inserción llegan a la vista por un evento DOM
  (`DRAWING_EDIT_EVENT`). `stopEvent` solo retiene los eventos de `[data-drawing-interactive]`.
- La tarjeta no es texto seleccionable: el tinte de selección del editor se pintaba detrás del SVG.

### Dibujo seleccionado: nunca se sustituye

Decisión: `.agents/decisions/editor-drawing-selected-atom-guard.md`.

- **`Enter` / `Shift+Enter` con el dibujo seleccionado = línea nueva debajo** (`newLineBelowAtom` en
  `selectedAtom.ts`). Una nota que empieza por un dibujo se abre con él seleccionado (`focus('start')` da
  `NodeSelection`), y el Enter de ProseMirror pondría el párrafo encima y su `Shift/Mod+Enter` sustituiría
  el dibujo; por eso los tres se consumen siempre con un dibujo seleccionado (también en solo lectura).
- **Al teclear o pegar** (`keepSelectedAtomProps`, plugin `drawingBlockGuard`; el divider usa el mismo):
  ProseMirror reemplazaría el nodo seleccionado por lo escrito. El guard crea un párrafo justo debajo
  (reutiliza uno vacío) y **mueve ahí la selección** antes de que la entrada siga, solo en eventos que
  seguro insertan: `handleKeyPress` con la misma condición con la que ProseMirror escribe (hay `charCode` y
  no es Ctrl sin Alt ni Cmd), `paste` con texto no vacío y `compositionstart`. Solo Backspace y Supr lo borran.
- **No excluir `Alt`:** Option+tecla en macOS y AltGr escriben `[ ] { } # @ | ~`; excluirlo no evitaba la
  escritura, solo que la selección se moviera antes, y una tecla que completaba una input rule se llevaba
  el dibujo.
- **No basta con `handleTextInput`:** el plugin de input rules de TipTap va siempre primero y, con una
  selección de nodo, toma el texto de los bloques de arriba como «texto antes del cursor»: una tecla que
  completa una regla sustituía ese rango y el dibujo con él.
- **No hay párrafo temporal:** crearlo es una edición normal, dentro del historial con grupo propio
  (`closeHistory`) al que se une la entrada siguiente (un solo Ctrl+Z quita texto y párrafo). Nada lo
  retira después. Una composición cancelada puede dejar un párrafo vacío: aceptado.
- **Inserciones que no vienen de la entrada de ProseMirror** deben salir antes del átomo seleccionado con
  `leaveSelectedAtom(editor)` o `stepOffSelectedAtom(tr)`: lo hacen `insertImageFiles` (`Editor.tsx`,
  asíncrono, no pasa por el guard), `insertSnippet` e `insertSectionRelation`. Tests sobre el editor real en
  `tests/lib/drawingSelectionGuard.test.ts`.
- **Bordes de la sección:** con el dibujo seleccionado, ↓/→ al final y ↑/← al principio crean el párrafo que
  falta (`caretBesideBlock`, ver `.agents/context/editor/editing.md` § "caret junto a un bloque");
  `Ctrl+End`/`Ctrl+Home` pasan al otro lado. Tras «Hecho» de un dibujo recién insertado el cursor queda en
  el párrafo de debajo.
- **Hueco conocido:** el kanban seleccionado por su asa no tiene este guard: teclear (también una tecla que
  completa una input rule) o `Shift/Mod+Enter` lo sustituyen.

### Vista previa (`lib/drawing/drawingPreview.ts`)

- SVG **inline** de `exportToSvg` (con `skipInliningFonts`), generado al mostrarse: nada se guarda en la nota.
- El chunk de Excalidraw (y Mermaid) solo se pide cuando el bloque entra en pantalla
  (`IntersectionObserver`) y **nunca en una sticky**; hasta entonces, y si falla, la tarjeta muestra
  `drawingText`.
- Caché por contenido (tema + kind + body): ni el scroll, ni cambiar de sección, ni deshacer regeneran.
- Al SVG se le quitan `href` de los `<a>`, `script`, `foreignObject` e `iframe` (un clic en un `<a>`
  navegaría la ventana).
- **Fuentes:** el SVG no las incrusta, así que el documento registra las caras de Excalidraw con `FontFace`
  desde `lib/drawing/excalidrawFontFaces.ts`, tabla **generada** del paquete
  (`node scripts/gen-excalidraw-font-faces.cjs`). `tests/lib/excalidrawFontFaces.test.ts` falla si no
  corresponde a la versión instalada: regenerarla al subir Excalidraw.

### Tamaño de la tarjeta (`lib/drawing/drawingSize.ts`)

- **Ancho = la regla de las imágenes** (`.agents/context/editor/editing.md` § "imágenes redimensionables"):
  sin `width`, la columna; con él, alineada a la izquierda mientras cabe y, al superar la columna en ancho
  legible, crece centrada hasta el ancho de contenido. Una ventana más estrecha solo lo recorta en pantalla.
- Asas a cada lado (`drawingWidthFromDrag` replica la geometría del CSS; doble clic quita `width`) y abajo
  para el alto. El arrastre solo cambia estado local: **una transacción al soltar** (`pointercancel` igual
  que `pointerup`); un arrastre que acaba en el ancho de partida no escribe.
- Un tamaño escrito a mano de otra forma (`width=900`, `WIDTH="900"`) se lee igual y al redimensionar se
  reescribe canónico: el marcador nunca queda con dos `width`.
- Alto: con `height`, fijo; sin él y sin `width`, el propio hasta 360 px; sin él y con `width`, la proporción
  del dibujo.

### Insertar

`/draw` y el botón del toolbar llaman a `insertDrawing`. Solo existen donde hay nodo de dibujo en el esquema
(no en notas vinculadas) y un lienzo en la ventana (`drawingEditorStore.available`: no en sticky).

## Lienzo de Excalidraw

`components/Drawing/DrawingOverlay.tsx` + `DrawingOverlayHost.tsx` + `stores/drawingEditorStore.ts`. La vista
del nodo y el overlay viven en árboles React distintos; el store guarda **una** sesión (`edit()` resuelve al
cerrar). El host se monta en `MainApp` (no sticky) y en `SectionWindowApp`.

### Carga y «Hecho»

- Siempre por `restoreScene` → `initialData`; nunca `updateScene` con elementos crudos.
- **«Hecho» escribe solo si el usuario cambió la escena.** Excalidraw toca una escena por el mero hecho de
  cargarla (re-mide texto al llegar su fuente, re-encamina flechas), así que la referencia es la escena en la
  **primera acción del usuario** (`pointerdown`/`keydown`/pegar/soltar, en captura). Sin acción, o con una
  que la deja igual, no se escribe: abrir y cerrar no cambia ni un byte.
- **Sin entrada hasta que las fuentes están** (`data-drawing-ready`): si la primera acción fuese anterior, la
  referencia tendría las medidas viejas y «Hecho» escribiría sin cambios reales.
- Estado guardado: `viewBackgroundColor` siempre; la rejilla solo si está activa.

### Mermaid en el lienzo

- Se convierte en memoria; sin cambios sigue siendo fuente byte a byte; con cambios pasa a `excalidraw`
  conservando los atributos (el overlay lo avisa). Si la conversión da una **imagen** (gantt, pie, mindmap,
  journey, gitGraph, timeline) no se abre el lienzo.
- **Etiquetas:** el conversor copia el label tal cual, y `<br>` (que la IA usa a menudo) saldría literal.
  `mermaidToScene` (única ruta: vista previa y lienzo) pasa los esqueletos por
  `normalizeMermaidSkeletonTexts` (`lib/drawing/mermaidLabels.ts`) **antes** de convertir (el texto se mide
  ya con sus saltos): `<br>` → `\n` y entidades básicas decodificadas; nunca toca la fuente.
- **Palabras partidas:** Mermaid dimensiona cada nodo con su fuente y Excalidraw escribe en Excalifont, más
  ancha, partiendo palabras. `fitMermaidLabels` mide cada palabra con canvas y, con la anchura que
  Excalidraw da al texto en cada forma (`labelMaxWidth`, réplica de su `getBoundTextMaxWidth`), baja la letra
  (con un mínimo) y si no basta ensancha la forma alrededor de su centro.
- **Tipos imagen:** `fitMermaidPictures` lleva la imagen al tamaño de su `viewBox` si el render la dio menor.
  El export oscuro de Excalidraw invierte el SVG pero no revierte las imágenes SVG, así que en tema oscuro se
  reconvierten con `theme: 'dark'` de Mermaid y se exportan sin invertir. `mermaidToScene` pasa siempre
  `theme` porque Mermaid conserva el último `initialize`.
- **Mermaid inválido:** la tarjeta enseña el error; *Edit* va `aria-disabled` (no `disabled`, para conservar
  el tooltip con el motivo) y `edit()` no hace nada.

### Arrastrar el dibujo

ProseMirror hace arrastrable un nodo con `NodeSelection` aunque sea `draggable: false`, así que un dibujo
seleccionado se puede mover (un paso de deshacer). Soltarlo en su sitio dejaba un paso de deshacer vacío:
`filterTransaction` en `drawingBlockGuard` lo descarta (`isNoopDrop`). No se cancela `dragstart`: impediría
mover el dibujo.

### Bloque vacío

Solo se elimina el bloque recién insertado en esa sesión (`/draw` cerrado sin dibujar) o uno que el usuario
vació y guardó; cancelar sobre un bloque vacío que ya existía (del CLI o la IA) no lo toca.

### El trabajo del lienzo nunca se pierde en silencio

`stores/drawingEditorStore.ts`, `lib/drawing/drawingReplace.ts`. El `<Editor>` lleva `key` por nota+sección,
así que cambiar lo que hay en pantalla (bandeja, archivo vinculado, archivar, un pull, la IA) desmonta el
NodeView con el lienzo abierto, y `replaceDocKeepingSelection` puede dejar otro dibujo en esa posición. Por
eso la sesión guarda su destino **por identidad** (`DrawingTarget`: nota, sección, el bloque tal como se
abrió y su ordinal entre idénticos) y «Hecho» sigue este orden:

1. Si el nodo vivo sigue siendo el bloque abierto (`kind` + `body`; los atributos **no** son identidad, y
   lo escrito conserva los `attrs` actuales) → `updateAttributes` (un Ctrl+Z).
2. Si no, se escribe en la sección por el store (`writeDrawingToSection` → `replaceDrawing`, tras
   `flushPendingEdits`), sustituyendo solo el bloque que sigue siendo el abierto.
3. Si ya no existe o cambió, **se pregunta**: insertarlo como bloque nuevo al final de su sección o, si la
   sección ya no existe, copiar su markdown; si la escritura falla, reintentar o copiar.

Solo un «descartar» explícito lo pierde; nunca se pisa lo que hay. En `beforeunload` (cierre, salir,
reinicio por actualización) `flushOpenDrawing` lo vuelca por la vía 2, o como bloque nuevo si el original
cambió o quedaba una pregunta sin responder; es de mejor esfuerzo (en una nota cifrada puede no llegar).

### Imágenes, diálogos y UI prohibida

- Imágenes del portapapeles: Excalidraw procesa el pegado; «Hecho» espera a que el elemento nuevo tenga su
  `fileId`. Soltar ficheros sigue bloqueado porque Excalidraw puede reemplazar la escena completa desde uno,
  incluso desde un PNG.
- Los diálogos de Excalidraw se montan en `<body>`, fuera del overlay: la trampa de foco los cuenta como
  parte del lienzo (`.excalidraw-modal-container`) y `drawing.css` les da los tokens del tema.
- Lo que Excalidraw 0.18 no deja quitar por props (librería, diálogo Mermaid/IA, exportar, incrustar web,
  marco de IA) se cierra en `onChange` en cuanto aparece (`closeForbiddenUi`); `drawing.css` solo oculta los
  disparadores. `validateEmbeddable={false}`, `aiEnabled={false}` y `onLinkOpen` va por
  `window.noteflow.openUrl`.
- `components/Drawing/drawing.css` mapea los tokens de Excalidraw al tema activo.

### Teclado

`claimKeys()` (`lib/keyScope.ts`): mientras el overlay está abierto `ownsKeys()` es `true` para cualquier
destino, también `<body>`. Lo respetan los atajos de captura (`App.tsx`, `SectionWindowApp`, `Ctrl+Tab` de
`NoteEditor`, `ContentView`), el `Supr` = «borrar nota» de `NoteEditor`, el Esc de `CommandPalette`,
`SettingsModal` y `VersionHistoryPanel` y el Ctrl+A de `NoteOverview` (pueden quedar montados detrás del
lienzo). **Un listener nuevo de `window` que actúe con teclas sueltas debe consultar `ownsKeys`.** El overlay
devuelve el foco al lienzo si sale (`focusin`). `Ctrl+Shift+Enter` = Hecho; `Esc` es de Excalidraw.

### Pruebas automatizadas

Se conduce la UI real con Playwright (`/draw`, doble clic, `[data-drawing-done]`, `[data-drawing-cancel]`); no
hay ganchos de prueba en el código.

## Ventanas, vistas y texto

### Ninguna ventana muestra contenido remoto

`electron/navigationGuard.ts` + `main.ts` (`web-contents-created`): `setWindowOpenHandler` siempre deniega
(y abre en el navegador del sistema solo `https:`, la misma regla que `app:open-url`); `will-navigate` cancela
todo lo que no sea el mismo documento. Cubre el Help de Excalidraw, sus enlaces y cualquier `<a href>` en
HTML renderizado. Tests en `tests/electron/navigationGuard.test.ts`.

### Otras ventanas

Sticky → la tarjeta con el texto del dibujo, sin vista previa ni edición (no carga Excalidraw). Vistas de
solo lectura (`htmlFromMarkdown` + `innerHTML`: vista de nota, hover card, vista de contenido, historial,
chat) → el `<pre data-drawing-fallback>` con `drawingText`, con un lápiz delante (en CSS va el escape
`"\270E"`, no el carácter). Ventana de sección → igual que la principal.

### El dibujo como texto (`lib/drawing/drawingCollapse.ts`, espejo `electron/drawingText.ts`)

Todo lo que lee el markdown de una sección sin renderizarlo ve lo que el dibujo **dice**, nunca el JSON:

- `collapseDrawings(md, 'text')` alimenta el índice de búsqueda global (`searchUtils.getNoteSearchIndex`,
  único sitio donde se construye el texto buscable) y el recuento de palabras.
- `stripDrawings` deja los dibujos fuera de los tags (`extractTags` y su espejo en
  `electron/ai/llm/tools.ts`): una escena está llena de colores `#e03131`.
- Las alarmas leen el markdown crudo, donde ninguna línea de un dibujo empieza por `- [ ]`.
- Búsqueda en la nota: `countDrawingMatches` cuenta en las etiquetas (en las conexiones solo si ninguna
  etiqueta coincide) y el bloque entero es el match (decoración de nodo). Los Mermaid son texto y no se colapsan.
- Recorte de previews (`clipHoldingImages`): cada dibujo se retiene entero tras una línea-ficha, para que el
  corte nunca caiga dentro (medio dibujo sería un bloque de código de JSON).
- El espejo de electron repite el reconocimiento del bloque y `drawingText`;
  `tests/lib/drawingCollapse.test.ts` compara ambos sobre documentos aleatorios.

## Dependencias y empaquetado

- **Versiones exactas en `devDependencies`:** `@excalidraw/excalidraw` 0.18.1 y
  `@excalidraw/mermaid-to-excalidraw` 2.2.2, más `overrides.mermaid = 11.12.1`. Van en `devDependencies`
  porque solo las usa el renderer (Vite las mete en `dist/`) y electron-builder copia al `app.asar` todo
  `node_modules` de producción: en `dependencies` añadían ~167 MB al instalador.
- **El override no es decorativo:** con el Mermaid 11.17.x que resuelve npm, los diagramas de clases, ER,
  estados y flowcharts con `subgraph` dejan de salir como elementos editables (el conversor cae a una
  imagen sin error visible). Al subir cualquiera de los tres, volver a comprobar los tipos.
- **Carga perezosa:** la única puerta al paquete es `loadExcalidraw()` (`src/lib/drawing/excalidrawAssets.ts`)
  y el `React.lazy` de `DrawingOverlayHost.tsx`. Nada de Excalidraw ni Mermaid entra en el bundle inicial de
  ninguna ventana; una sticky nunca lo carga. No importarlo de forma estática desde código de arranque.
- **Fuentes autoalojadas sin versionar binarios:** el plugin `noteflow:excalidraw-fonts` de `vite.config.ts`
  las sirve desde `node_modules` en dev y las emite en `dist/excalidraw/fonts/**` al compilar. Sin Xiaolai
  (CJK, 12,7 MB): el texto CJK cae a una fuente del sistema y deja errores `ERR_FILE_NOT_FOUND` en consola.
- **`window.EXCALIDRAW_ASSET_PATH` debe ser una URL absoluta** (`new URL('excalidraw/', location.href)`) y
  fijarse antes de evaluar el módulo: Excalidraw resuelve las rutas con `/` o `./` contra
  `location.origin`, que empaquetado es `file://` a secas (la raíz del disco).
- **Fallback a CDN parcheado en build:** Excalidraw añade siempre `https://esm.sh/…` como última fuente de
  cada `FontFace`; la CSP lo bloquea pero Chromium lo comprueba al crear la cara (~230 violaciones
  `font-src`). El mismo plugin reescribe ese literal a la ruta local y, **solo en build de producción**
  (`generateBundle`), falla si la reescritura no se aplicó o si algún chunk contiene `https://esm.sh/`. En dev
  es de mejor esfuerzo.
- **CSP sin cambios:** con fuentes incrustadas, el recorte de glifos de `exportToSvg` usa `new Function`
  (bloqueado por `script-src 'self'`) y su worker no arranca desde `file://`. Con `skipInliningFonts` no hay
  errores ni se carga el chunk de recorte. No añadir `'unsafe-eval'` por esto.
