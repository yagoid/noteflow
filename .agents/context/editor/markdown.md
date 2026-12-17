# Editor: Markdown y round-trip md ↔ html

- [Dónde vive la conversión](#dónde-vive-la-conversión)
- [Harness de round-trip](#harness-de-round-trip)
- [Separadores y saltos de línea entre bloques](#separadores-y-saltos-de-línea-entre-bloques)
- [Marcas inline](#marcas-inline)
- [Listas](#listas)
- [Headings y citas](#headings-y-citas)
- [Bloques de código](#bloques-de-código)
- [Tablero kanban](#tablero-kanban)
- [Ambigüedades del formato](#ambigüedades-del-formato)

El editor TipTap guarda Markdown plano en el cuerpo de la sección. El CLI y la app móvil leen y
escriben el mismo Markdown, así que el ciclo md → html → md tiene que ser estable: cualquier asimetría
reescribe las notas del usuario en silencio al guardar. Las tablas están en
`.agents/context/editor/tables.md` y las fórmulas LaTeX en `.agents/context/editor/math.md`.

## Dónde vive la conversión

### Fuente única y esquema

- `src/lib/markdownHtml.ts` es la única fuente de verdad de la conversión y debe mantenerse simétrica:
  `htmlFromMarkdown`/`blockElToMd` para bloques, `inlineToHtml`/`inlineElToMd` para marcas.
  `inlineToHtml` vive en `src/lib/markdownInline.ts`, hoja compartida con `src/lib/kanban.ts` para no
  crear ciclos de imports.
- Las mismas funciones pintan los previews (vista de nota, tarjeta de preview, chat), así que un
  elemento nuevo aparece también ahí sin código extra.
- `Editor.tsx` registra las extensiones una a una (sin StarterKit). Toda extensión que cambie el
  esquema (nodos, marcas, atributos) va en `schemaExtensions()` de
  `src/components/Editor/editorExtensions.ts`; en `Editor.tsx` solo van las de comportamiento. Motivo:
  el harness construye el esquema con esa misma lista y así no puede divergir de la app.
- Todo esto es Markdown del cuerpo: no toca el frontmatter ni los tres espejos del formato de nota
  (`src/lib/noteUtils.ts`, `electron/noteFormat.ts`, `cli/noteflow.js`). En `cli/` y `electron/` no
  hay espejo de este parser.

### Espejo en la app móvil

`noteflow-mobile/src/editor-web/converters.ts` (repo aparte) es una copia literal de
`markdownHtml.ts`, con `kanban.ts`, `markdownInline.ts`, `mathMarkdown.ts` y `tableWidth.ts` también copiados bajo los
mismos nombres. Todo cambio en estos ficheros se porta al móvil como diff; nunca se edita allí primero.
El esquema del editor web móvil se mantiene a la par (por ejemplo, ítems de lista `paragraph+ list*`).

### Markdown plano (notas vinculadas)

`htmlFromMarkdown(md, { plain: true })` y `schemaExtensions({ plain: true })` no leen ni escriben la
sintaxis propia de NoteFlow (kanban, `++`, `==`, 📅⏰🔺, enlaces a sección, ancho de columna): queda como
texto, y `htmlToMarkdown(html, { plain: true })` no escapa `++`/`==`. La opción `imageSrc` es solo para
previews de solo lectura. `Editor.tsx` pasa `{ plain }` en todas sus llamadas (normalizador de
`setLinkedNormalizer`, `saveContent`, snapshot del historial, comparación y normalización del sync
externo); deben ir siempre con la misma opción, o `preserveUnchangedBlocks` y el «nada cambió»
compararían serializaciones distintas. Las demás llamadas (`kanbanCommands`, `agentSend`, `notionHtml`)
nunca escriben en una nota vinculada. Detalle en `.agents/context/notes/linked.md`.

## Harness de round-trip

`tests/lib/editorRoundTrip.test.ts` (entorno happy-dom) prueba el ciclo real con el esquema real
(`getSchema(schemaExtensions())`, que no instancia NodeViews): cargar =
`createDocument(htmlFromMarkdown(md), schema)`, guardar =
`htmlToMarkdown(getHTMLFromFragment(doc.content, schema))` (`tests/helpers/editorPipeline.ts`).

Invariantes que vigila:

1. **Sin pérdida:** todo documento que el editor puede tener vuelve igual (`load(save(D))` = `D` y el
   markdown es punto fijo). Fuzz con semilla en `tests/helpers/docFuzz.ts` (marcas, breaks y rachas,
   párrafos vacíos, headings, HR, código, citas, tablas con y sin ancho, tableros, las tres listas
   anidadas hasta 3 niveles, atributos de tarea) y barridos exhaustivos de todo par de tipos de bloque
   y de listas anidadas.
2. **Estable:** markdown arbitrario (también malformado) llega a un punto fijo como mucho en el segundo
   guardado, sin perder texto (`lostText`: letras y dígitos del original siguen todos), y en el primero
   si no es ambiguo.
3. **Fixtures byte a byte:** secciones canónicas en `tests/helpers/roundTripFixtures.ts`, incluido un
   trozo real de nota.

Cómo ampliarlo: un bloque o marca nuevo se añade al generador (`genBlock`/`inline`) y, si el formato
no puede distinguirlo de otro documento, a `ambiguity()` con comentario de por qué y en qué vuelve.
Nunca se relaja una aserción. Un bug de «línea que vuelve» de una nota real se añade como fixture.

- Fuzz profundo en local: `FUZZ_SEEDS=50000 npx vitest run tests/lib/editorRoundTrip.test.ts` (por
  defecto 4000 + 2000).
- Trampa: happy-dom mantiene vivos los documentos parseados hasta que corren sus tareas pendientes; los
  bucles largos hacen `await breathe()` cada 25 casos o el worker se queda sin memoria.
- El resto de tests corre en entorno node; los que solo necesitan `htmlToMarkdown` usan
  `tests/helpers/miniDom.ts` (solo entiende la salida de `htmlFromMarkdown`).

## Separadores y saltos de línea entre bloques

### Orden de detección de bloque

`blockKind` es la única función que decide el tipo de bloque (la usan el render y `groupBlocks`):
code fence → fórmula → heading → HR → kanban → lista → blockquote → tabla → párrafo. Pipeline: pre-pasadas
`isolateCodeFences` → `isolateKanbanBlocks` → `isolateMathBlocks`, split por `\n\n`, `groupBlocks` y `blockToHtml` por bloque.

### Invariante del separador en `blockElToMd`

Cada bloque serializado termina en exactamente `\n\n`, porque `htmlFromMarkdown` separa bloques con
`split(/\n\n/)`. Un `\n` de más hace que el siguiente bloque se relea con un hard break inicial y el
hueco crece en cada guardado. Quién pone el separador: `tableElToMd` ya devuelve su `\n\n`; `listElToMd`
cierra el último ítem con un solo `\n` y el caso `ul`/`ol` suma otro; el kanban suma `\n\n` porque su
serializador acaba en el marcador de cierre.

Aritmética que el parser invierte: un textblock que acaba en *m* hard breaks escribe *m* `\n` extra;
toda lista de nivel superior acaba en un `\n` extra; las listas anidadas van justo tras su ítem. Entre
dos listas de nivel superior hay 1 línea en blanco de separador + *m*; entre ítems hermanos, *m*.

### El `\n` impar entre bloques (`groupBlocks`)

El split por `\n\n` deja el `\n` impar al principio del bloque siguiente. Si ese bloque es un párrafo,
queda como break inicial (`<p><br>y`). Si es otro bloque (heading, lista, fence, tabla, cita, HR,
tablero), que no puede empezar por un break, es el break final del bloque de encima
(`attachTrailingBreak`): párrafo o último ítem de lista; si encima hay un bloque que no admite breaks
o es el inicio del texto, se descarta. Por eso `ensureBlockStart` (pre-pasadas de fences y tableros) no
fuerza paridad par: solo separa líneas pegadas.

### Salto final del texto

En el nivel superior, `markdownBlocksToHtml` quita un único `\n` final (dos o más son líneas en
blanco). Un fichero que acaba en salto (otro editor, el CLI, un LLM) dejaría si no un `<br>` al final
de la última línea. Un texto que acaba en cita guarda `> quote`, sin una línea `>` vacía de más.

### Bloques pegados a un heading o a una tabla

Una línea heading dentro de un bloque de párrafo (`## Título\n- a`) corta el bloque: lo de encima y lo
de debajo se clasifican como bloques propios, igual que se releen tras guardar. Las filas de una tabla
llegan hasta la primera línea sin `|`; lo pegado debajo es un bloque propio (nunca se descarta). Motivo:
sin esto el resultado no era idempotente y el texto que un LLM pega tras una tabla se perdía.

## Marcas inline

### Negrita neutra y resaltado

La negrita (`**`) no usa el color de acento. El texto en color de acento es una marca aparte, el
resaltado `==texto==` → `<mark>` (`@tiptap/extension-highlight`, `multicolor` off).

### Subrayado y resaltado: reglas de flanqueo

Markdown no tiene subrayado: NoteFlow escribe `<u>` como `++…++`. Como `+` y `=` abundan en texto
plano, un delimitador solo cuenta si flanquea el texto (`flankedMarkRe` en `markdownInline.ts`): el que
abre no va precedido de letra, dígito ni del propio carácter y lo que sigue a su racha no es espacio;
el que cierra no va seguido de letra, dígito ni del propio carácter (toma los dos últimos de la racha:
`++Learn C++++`). Así siguen siendo texto `C++`, `C++11 vs C++14`, `a++b++`, `a == b`, `x==y`,
`a === b === c`. Se tolera espacio antes del cierre porque builds anteriores escribían `++palabra ++`
(el doble clic de Windows selecciona el espacio final). No hay subrayado ni resaltado dentro de palabra.

- `@tiptap/extension-underline` no tiene input rule: teclear `++x++` no convierte al vuelo, sí al
  recargar.
- **Spans protegidos:** en `inlineToHtml` los code spans se procesan primero (`` `[a](b)` `` es código
  literal) y, antes de las regex de marcas, los code spans y las etiquetas generadas (`<img>`, `<a>`,
  enlace a sección) se apartan tras placeholders de uso privado (`\uE000n\uE001`) y se restauran al
  final. Evita que dos code spans en una línea (`` `i++` y `j++` ``) se emparejen entre sí o que `*`,
  `__`, `++` de una URL abran marcas.
- **Vuelta (`writeInline`/`spreadMarks`/`writeLine`):** los delimitadores se resuelven con la línea
  completa: una marca que cruza un `<br>` se cierra y reabre, el espacio de los bordes sale fuera
  (`<u>word </u>` → `++word++ `) y la línea se relee como la lee el parser. Un `++`/`==` literal que se
  leería como marca lleva barra; una marca que aun así no volvería igual se escribe sin delimitadores:
  se pierde el formato, nunca el texto.
- **Ambigüedades que quedan:** markdown que ya es sintaxis válida al abrirlo (`++i … i++` en prosa
  escrita por otra herramienta) se lee como marca; marcas de distinto tipo cruzadas (`++a ==b++ c==`)
  dan HTML mal anidado, como `**`/`*`. Tests en `tests/lib/markdownInline.test.ts`.

### Escapes con barra invertida

Lo que se ve en el editor es lo que se guarda y lo que vuelve al reabrir: `a*b c*d` tecleado (o una
celda pegada de una hoja de cálculo) no puede volver en cursiva.

- **Lectura (`markdownInline.ts`):** `INLINE_ESCAPABLE` = `` ` * _ ~ [ ] ! + = ``. La barra solo escapa
  ante esos caracteres; ante cualquier otro es texto, así `C:\Users\me` y `\\server\share` se leen tal
  cual. Ante uno de ellos las barras se emparejan (`\\*` = `\` + un `*` que sigue siendo sintaxis).
  `$` tiene un escape contextual (`.agents/context/editor/math.md` § "Escape contextual del dólar").
  `inlineLiteralSpans` lee code spans, fórmulas y escapes de izquierda a derecha antes que nada: un backtick
  escapado no abre código y dentro de un code span no hay escapes. El escape se aparta con su fuente,
  así que en URLs y `src` de imágenes se reescribe exacto.
- **Escritura (`writeLine` en `markdownHtml.ts`):** cada línea se escribe y se relee con el parser
  (`readInline`). Mientras un carácter del texto se lea como sintaxis, lleva barra y se relee: un
  backtick que abre code span, el `[` o `!` que empieza enlace o imagen, el `*`/`_`/`~` consumido como
  delimitador (con su racha: `\_\_init\_\_`), el primer `+`/`=` de un par no pretendido. Siempre: un
  `]` dentro del texto de un enlace o pill, y una `\` ante un carácter escapable se dobla
  (`C:\_x` → `C:\\_x`). En un heading los breaks pasan a espacio antes de escapar.
- **Solo lo necesario:** `snake_case`, `a * b`, `5*3`, `~5`, un backtick suelto, `[x]`, `C++`, `a == b`,
  URLs y rutas se escriben tal cual; una nota que no necesitaba escapes se guarda idéntica.
- **Garantía probada** (fuzz en `tests/lib/markdownEscapes.test.ts`, documento → .md → documento):
  texto lleno de caracteres de sintaxis, con y sin marcas, en párrafos y celdas, vuelve igual. No
  cubre markdown arbitrario → editor → markdown: ahí llega a punto fijo en el segundo guardado, pero
  puede perder un enlace cuando su texto se empareja con delimitadores de fuera (`[*](x)…*`).
- **Efectos conocidos:** una nota con `\X` escrita por Obsidian, un LLM o el CLI muestra `X`. Un texto
  viejo del editor con `\_` o `\*` literales fuera de código pierde la barra al abrirse y, si se edita
  esa sección, también en disco. La búsqueda va sobre el markdown crudo: `__init__` no encuentra
  `\_\_init\_\_`. No hay escapes de bloque (`\#`, `\-`): ver § "Ambigüedades del formato".

## Listas

### Tareas, viñetas y numeradas nunca son hermanas

En el esquema un `taskList` solo contiene `taskItem` y un `bulletList`/`orderedList` solo `listItem`:
ítems de distinto tipo son listas consecutivas. En `groupBlocks` (`continueList`) un bloque continúa
la lista de encima solo si empieza por un ítem anidado (tras cualquier número de líneas en blanco, que
son breaks del ítem de encima) o por un ítem de nivel superior del mismo tipo tras una línea en blanco.
Un ítem de nivel superior de otro tipo abre lista nueva y la línea en blanco anterior es el separador.
`renderMdListItems` agrupa los hermanos consecutivos por tipo a cualquier profundidad, así el HTML ya
es el documento que construye ProseMirror. Motivo: fundir tipos distintos en una lista producía una
línea fantasma que volvía en cada guardado. `- [ ] a\n- b` no son dos tareas.

### Contenido de un ítem de lista: `paragraph+ list*`

`LIST_ITEM_CONTENT` en `editorExtensions.ts`, para `listItem` y `taskItem`: es lo que una lista
markdown sabe escribir (texto y luego sublistas). Con esto las input rules de bloque no saltan en la
segunda línea del ítem, ProseMirror coloca fuera de la lista (partiéndola) los bloques pegados o
insertados, y Backspace al inicio del ítem que sigue a uno con subítems lo anida tras ellos. Tests de
edición con un `Editor` real en `editorRoundTrip.test.ts`.
Decisión: `.agents/decisions/editor-list-item-content.md`.

### Marcadores de tarea y viñeta vacía

- Tras `[ ]`/`[x]` se exige espacio o fin de línea (como en los parsers de kanban y alarmas):
  `- [x](url)` es una viñeta con un enlace y `- [ ]foo` es una viñeta con texto `[ ]foo`.
- `[ ] ` tecleado al principio de una viñeta o ítem numerado se convierte en tarea al vuelo
  (`listItemTaskInputRule.ts`, input rule de `DeadlineTaskItem`, port de la del móvil). La regla de
  serie de TipTap no puede porque un `listItem` empieza por párrafo. Parte la lista (la cola numerada
  reinicia en 1, como en el `.md`) y se une a una lista de tareas contigua. Tests en
  `tests/components/taskItemEditing.test.ts`.
- **Marcador vacío `- ` (`emptyMarkerIsItem`):** `listElToMd` escribe así una viñeta vacía y una cuya
  primera línea es un hard break. Solo justo debajo de una viñeta hermana se lee como línea en blanco
  (legado de la era YAML: break del ítem de encima); en cualquier otro sitio es una viñeta vacía, para
  no perder el texto que sigue. El parser nunca descarta líneas: texto antes del primer ítem sale como
  párrafo encima de la lista, y tras el marcador se acepta tabulador igual que en la detección de bloque.

### Tareas multilínea: anotaciones en líneas de continuación

El serializador escribe 📅⏰🔺 en la primera línea. De una línea de continuación (formato de builds
antiguos) el parser recupera solo los tipos que la tarea aún no tiene; si ya lo tiene, la anotación es
texto del usuario y se queda (`was 📅2025-12-20 before slip`). Tests en `tests/lib/markdownHtml.test.ts`.

## Headings y citas

### Headings: una sola línea

Un heading markdown no admite saltos: `headingElToMd` escribe cada hard break como un espacio (sin los
de los bordes, colapsando rachas), porque `# a\nb` es heading + párrafo para cualquier lector. Un
heading vacío se guarda como párrafo vacío, no como `### ` (que volvería como texto). En el editor,
`LineBreak` (`HardBreak` extendido en `editorExtensions.ts`) hace que Shift+Enter o Mod+Enter dentro de
un heading lo parta como Enter.

### Citas (`> texto`)

`@tiptap/extension-blockquote` con contenido `block+` (listas, código, headings, tablas, citas
anidadas). `blockElToMd` serializa los bloques de la cita como markdown normal y prefija cada línea con
`> ` (línea vacía → `>`), quitando solo el separador `\n\n` del último bloque, para no perder breaks
finales. `mdBlockquoteToHtml` quita el `> ` y parsea el resto con `markdownBlocksToHtml`. Dentro de una
cita no se detectan tableros kanban (`quoteDepth`): el esquema los sacaría de la cita, así que sus
marcadores siguen siendo texto citado. El borde usa `--code-accent` con fallback a `--accent` (ver
`.agents/context/desktop/themes.md` § "Colores del editor (overrides sobre el tema)").

### Atajos de cita y de bloque de código

La cita no tiene atajo: `Quote` en `editorExtensions.ts` vacía el `Mod-Shift-b` de TipTap. Ctrl/Cmd+
Shift+B es bloque de código y va en el keymap de la extensión `CodeBlock`, no en un `onKeyDown` del
wrapper. Motivo: con los dos registrados se disparaban ambos y el bloque salía dentro de una cita.
Dentro de una cita crea el bloque en la cita; en un ítem de lista lo saca de la lista. Tests en
`tests/lib/editorShortcuts.test.ts`.

## Bloques de código

### Fences pegados y anidados (`isolateCodeFences`)

El fence solo se detecta como primera línea de un bloque y los bloques se cortan por `\n\n`, así que
una pre-pasada por líneas, antes del split:

1. Empareja fences de izquierda a derecha: apertura = línea en columna 0 que empieza por ```` ``` ````;
   cierre = la primera línea posterior en columna 0 que es solo ```` ``` ````. Una apertura sin cierre
   no se toca. Los fences indentados (dentro de un ítem) no cuentan.
2. Las líneas vacías dentro de un par pasan al centinela `FENCE_BLANK` (se borra al pintar el `<pre>`)
   para que el split no parta el código.
3. Asegura un límite de bloque antes de cada apertura pegada a la línea de encima (`ensureBlockStart`).
4. El bloque llega hasta el último cierre de su bloque `\n\n`, no el primero; solo si tras ese cierre
   hay contenido pegado se añade un límite.
5. **Racha de cierre:** las líneas ```` ``` ```` sueltas pegadas justo tras un cierre, si la racha
   termina en línea vacía o fin de texto, son parte de ese cierre y no abren par.

Por qué el último cierre y la racha: `blockElToMd` siempre escribe fences de 3 backticks, así que un
código cuyo contenido tiene sus propias líneas ```` ``` ```` (un snippet de README) se escribe como
fences anidados; cerrar en el primero perdería esas líneas. Resultado: párrafo, fence y tarea sin
líneas en blanco entre ellos (típico del LLM) dan tres bloques; el markdown bien separado se pinta como
sin la pre-pasada. Las líneas vacías al final del código se descartan al leer. Tests en
`tests/lib/markdownHtml.test.ts`. Decisión: `.agents/decisions/editor-nested-fences.md`.

### Ambigüedades de los fences anidados

Inherentes a escribir fences anidados con 3 backticks (lista no exhaustiva):

- Dos fences pegados sin línea en blanco entre ellos se leen como un bloque con el segundo dentro.
- Dos líneas ```` ``` ```` sueltas seguidas, luego una línea en blanco y más contenido antes del cierre
  real (anidamiento de 3 niveles, o un snippet que empieza por línea en blanco pegado tras otro) se
  confunden con la racha de cierre: el bloque se parte y, si hay otro fence más adelante en la sección,
  la ```` ``` ```` sobrante se empareja con él y fusiona todo lo de en medio en un código sin lenguaje.
  Con 2 niveles (el caso realista) no se conoce rotura.
- Snippet anidado seguido de línea en blanco y más texto dentro del mismo bloque: se pierde el cierre
  anidado y el texto sale como párrafo.
- Un snippet anidado que abre con ```` ``` ```` suelto y tiene líneas en blanco dentro se parte en
  código vacío + párrafos.
- Bloque que termina en snippet anidado con contenido pegado detrás (solo markdown externo) y otro
  fence más adelante: se fusiona.
- Fences de 4 backticks: la apertura cuenta como fence de 3 con lenguaje `` `md `` y la línea de 4 nunca
  cierra. `~~~` no es fence.
- Líneas que son literalmente ```` ``` ```` en columna 0 dentro de un párrafo o ítem y que se emparejan
  entre sí se aíslan como bloque de código.

### Lenguaje y autodetección (`src/lib/codeLanguage.ts`)

- El nodo guarda siempre el id real de lowlight en `node.attrs.language`, no el label, para no romper
  resaltado ni round-trip. «Plain text» explícito se guarda como `plaintext` (`isPlainTextLanguage`
  acepta también `text`/`txt`/`plain`) y apaga la detección.
- Un bloque sin lenguaje se resalta con `detectCodeLanguage(texto)` o queda en texto plano si devuelve
  `null`. Es solo de visualización: no escribe `language` en el nodo ni en la nota (sin churn de sync al
  abrir notas viejas). `editorExtensions.ts` envuelve lowlight con `withLanguageDetection`, que sustituye
  `highlightAuto` (lo que el plugin de TipTap llama para los bloques sin lenguaje).
- El detector es heurístico y conservador: gana un lenguaje solo con puntuación ≥2 y ventaja ≥1 (empate
  → `null`). SQL solo con palabras clave en mayúsculas; una línea de shell solo cuenta si empieza por una
  herramienta que no es palabra (`npm`, `cd`, `sudo`), por `git <subcomando>` o por un comando-palabra
  con un token de comando (flag, ruta, `|`, `$var`…), porque «export the report» o «git is great» son
  prosa. Tests en `tests/lib/codeLanguage.test.ts`, con casos de texto que debe quedar plano.
- Decisión: `.agents/decisions/editor-code-language-detection.md`.

### Botones y selector de lenguaje (`CodeBlockWithCopy.tsx`)

- Los chips de lenguaje y Copy son hermanos del `<pre>` dentro del wrapper `.code-block-node`, no
  hijos: así el `overflow-x: auto` del `pre` no los arrastra al hacer scroll horizontal. No se reserva
  hueco para ellos en el bloque.
- El dropdown de lenguaje se porta a `document.body` con `position: fixed` para que no lo recorte el
  `overflow-x` del `pre`. Mientras está abierto el wrapper lleva `is-menu-open` y los chips siguen
  visibles, porque el ratón sale del bloque para llegar al menú.
- El selector no toca `markdownHtml.ts` ni el formato.

## Tablero kanban

Formato en disco y round-trip en `src/lib/kanban.ts` (tests en `tests/lib/kanban.test.ts`, con fuzz de
round-trip); editor en `src/components/Editor/KanbanBoard.ts` + `KanbanBoardView.tsx`. La UX está en la
skill `noteflow-features` (`.agents/skills/noteflow-features/references/editor.md` § "Tablero kanban
dentro de la nota").

### Formato en disco

```md
<!-- kanban done="Done" -->
- Todo
  - [ ] Design the NodeView 📅2026-10-12 🔺high
    - sub-bullet (se conserva literal como `extra` de la tarjeta)
- Done
  - [x] Pick the format
<!-- /kanban -->
```

- Marcadores en columna 0; puede haber varios por sección. Los atributos de apertura son un string
  crudo (`attrs`) que se reescribe literal; solo se interpreta `done="<columna>"` (valores con
  `& " < >` como entidades). Columna = `- nombre` en columna 0. Tarjeta = tarea con exactamente 2
  espacios, con 📅⏰🔺 en el mismo orden que `listElToMd` (helper compartido `taskAnnotationsToMd`).
  Líneas más indentadas (≥3 espacios o tab) = `extra` de la tarjeta anterior, literal.
- **Nunca destroza contenido:** si algo entre los marcadores no encaja (párrafo, bullet que no es
  tarea, indentación rara, lista ordenada, otro marcador…), `parseKanbanMarkdown` devuelve `null` y la
  región se pinta como texto literal. Una apertura sin cierre queda intacta. La normalización de un
  tablero válido es solo de forma (espacios, orden de anotaciones, líneas en blanco internas, límites
  `\n\n`).
- `serializeKanbanMarkdown` siempre es re-parseable: aplana saltos de línea e indenta extras mal
  indentados. `done` manda y se sincroniza en `attrs` con `setKanbanAttr`.
- Las alarmas también salen de las tarjetas (`TASK_ALARM_RE` admite indentación).

### Pre-pasada `isolateKanbanBlocks`

Corre después de `isolateCodeFences`, porque necesita saber qué líneas son código (`codeBlockLines`,
la misma regla que `ensureBlockStart`/`groupBlocks`) e ignora aperturas dentro de código. Empareja cada
apertura con el primer cierre posterior; solo si la región parsea como tablero asegura límites
antes/después y protege sus líneas vacías con `FENCE_BLANK`. Si no parsea, sigue en la línea
siguiente. Un ```` ``` ```` pegado justo tras el cierre deja ese tablero como texto. Un tablero pegado
entre dos fences sin líneas en blanco queda dentro del código (ambigüedad aceptada, sin pérdida).

### HTML y vuelta

`kanbanDataToHtml` genera `div[data-type="kanban"]` con columnas y tarjetas. La fuente de verdad de la
vuelta son los atributos `data-*` (`data-name`, `data-md`, `data-extra`…), no el HTML interior.
`blockElToMd` trata ese `div` antes de la bajada genérica a hijos. `data-attrs` se escribe con `done` ya
sincronizado y `kanbanDataFromElement` lee `done` de ahí, así un `attrs` desfasado (tras renombrar la
columna done) no pierde la columna al guardar. `looksLikeMarkdown` detecta la línea de apertura, así que
pegar un tablero pasa por `htmlFromMarkdown`.

### Nodo y NodeView

- Nodo `kanbanBoard`: bloque atom, seleccionable, con un único atributo `board` (`KanbanBoardData`,
  JSON-safe). `renderHTML` devuelve el DOM de `kanbanDataToHtml` (no un DOMOutputSpec espejo), así
  guardar, pegar y undo/redo reescriben el mismo markdown. `renderText` = el markdown. Test de la ruta
  carga → atributo clonado por JSON → render → guardado en `tests/lib/kanbanOps.test.ts`.
- **Solo en el nivel superior:** grupo propio `topBlock` y documento `(block | topBlock)+`
  (`TopLevelDocument` en `editorExtensions.ts`). Motivo: un tablero dentro de un ítem, cita o celda lo
  tiraría el serializador; así pegar uno dentro de una lista parte la lista.
- Todo cambio es una transformación pura de `src/lib/kanbanOps.ts` aplicada al nodo vivo
  (`editor.state.doc.nodeAt(getPos())`, no al closure del render) y escrita con `updateAttributes`, una
  transacción normal. Las ops devuelven el mismo objeto si no cambian nada (sin transacción vacía).
- La semántica de la columna done vive en `kanbanOps`: los nombres de columna se hacen únicos (sufijo
  « 2») al añadir o renombrar, porque el nombre identifica la columna done.
- `md` de una tarjeta nunca lleva anotaciones: `applyCardText` aplana a una línea y saca 📅⏰🔺 tecleados
  a sus campos. Se pinta con `inlineToHtml` vía `innerHTML`, por eso `inlineToHtml` escapa `"` en los
  valores de atributo (`src`, `alt`, `href`, ids de relación): una URL no puede inyectar atributos.

### Foco, teclado y eventos del tablero

- Todo `.kanban-board` lleva `data-kanban-interactive`: el `stopEvent` del nodo entrega a React
  cualquier evento de dentro e `ignoreMutation` es siempre true.
- Mousedown fuera de campos de texto hace `preventDefault` y enfoca la raíz del tablero (`tabIndex=-1`):
  no mueve el caret de ProseMirror. ProseMirror no ve las teclas del tablero, así que en la raíz
  Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y llaman a `editor.commands.undo/redo`. Tras aplicar algo desde un menú
  o picker el foco vuelve a la raíz, para que Ctrl+Z funcione enseguida.
- En los textarea inline las teclas sin modificador hacen `stopPropagation`; las combinaciones con
  Ctrl/Meta siguen burbujeando (atajos globales).
- Borrar una columna con tarjetas se confirma inline en el menú, no con `ConfirmModal`: sus atajos
  escuchan en `window` y el `onKeyDown` de `NoteEditor` hace `stopPropagation` de todo lo que nace en
  su árbol React, portales incluidos.
- Los handlers `onPaste`/`onDrop` del wrapper de `Editor.tsx` ignoran eventos nacidos en widgets de
  NodeView o sus popups (`isEditorWidgetTarget`): actúan sobre la selección de ProseMirror, que puede
  ser la NodeSelection del propio tablero (pegar una captura lo reemplazaba).

### Sync externo con el tablero enfocado

El contenido externo se aplica también con el foco en el editor (ver
`.agents/context/desktop/navigation.md` § "Sync de contenido externo en los editores"). Excepción: con el foco en un campo de texto de un widget
(`widgetFieldHasFocus` en `src/lib/editorFocus.ts`, solo si `document.hasFocus()`) el borrador vive en
React fuera de ProseMirror y no se reemplaza el documento: se difiere y se reintenta en `focusout` del
editor (tras `setTimeout(0)`, después del commit por `onBlur`) y en `blur` de la ventana. Si mientras
tanto hay una edición local, `saveContent` funde primero lo diferido; si no, guardaría el documento
viejo encima. Con el foco en la raíz del tablero no se difiere: no hay borrador.

### Arrastre y ancho

- Drag & drop propio con pointer events. Motivo: con HTML5 DnD el drop lo intercepta ProseMirror. Los
  helpers (umbral, auto-scroll, `verticalScroller`, `swallowNextClick`) están en
  `src/components/Editor/pointerDrag.ts`, compartidos con el arrastre de tareas y el de asas de tabla.
  `clientX/Y`, `getBoundingClientRect()` y los px del ghost comparten espacio porque el zoom de UI es
  nativo: se comparan sin conversión.
- El tablero no respeta la columna Readable (decisión del usuario): el wrapper anula el padding
  horizontal del editor con márgenes negativos (`--pm-pad-l`, `--pm-pad-r`, `--pm-bleed-r` en
  `index.css`) y el scroller interno lo repone. Si las columnas no caben, scroll horizontal dentro del
  tablero; el scroller de la nota sigue con `overflow-x: hidden`.

### Búsqueda y previews

- El texto de un atom no tiene nodos de texto para las decoraciones: `SearchHighlightExtension` cuenta
  los matches con `countKanbanMatches` (`src/lib/kanbanSearch.ts`) y pone una decoración de nodo por
  tablero; el NodeView pinta los matches con `highlightHtml`, la misma función, así el conteo no puede
  divergir. Tests en `tests/lib/kanbanSearch.test.ts`.
- Previews y chat pintan el HTML estático de `htmlFromMarkdown`, con CSS de mini tablero de solo
  lectura; es también el fallback si el NodeView aún no se montó. En modo texto se ve el markdown.

## Ambigüedades del formato

Inherentes: no se arreglan sin cambiar el formato en disco, que comparten CLI y app móvil. Son
documentos que se escriben igual que otro distinto; `ambiguity()` en `tests/helpers/docFuzz.ts` los
nombra uno a uno y esta lista se mantiene en sync con ella.

- **Dos listas del mismo tipo seguidas** (también anidadas) = una lista cuyo ítem acaba en break.
- **Línea en blanco dentro de un párrafo o ítem** (2+ breaks seguidos con texto detrás) = dos párrafos
  (en un ítem: la lista + un párrafo).
- **Breaks finales antes de otro bloque:** 2+ = un párrafo vacío; 1 antes de un párrafo = break
  inicial de ese párrafo (vuelve lo segundo). 2+ breaks iniciales en un párrafo que no es el primero =
  párrafo vacío. Igual al final de una cita.
- **Ítem de nivel superior que acaba en 3+ breaks antes de su hermano** = lista + párrafo vacío +
  lista (en anidadas la indentación lo distingue).
- **Viñeta vacía o que empieza por break, justo debajo de otra viñeta:** se lee como línea en blanco y
  el texto que seguía se une al ítem de encima (sin perderse).
- **Hard break en un heading:** se escribe como espacio.
- **Varios párrafos en un ítem o en una celda** → uno con breaks (el texto no cambia).
- **Bordes del documento:** `htmlToMarkdown` hace `.trim()`: párrafos vacíos, breaks y espacios al
  inicio o al final se pierden; un ítem vacío como última línea pierde el espacio (`1.`, `-`) y vuelve
  como texto.
- **Texto que parece sintaxis de bloque** en una línea de continuación (`# x`, `- x`, `1. x`, `> x`,
  ```` ``` ````, fila separadora bajo una línea con `|`, `<!--`, `---`): no hay escapes de bloque, así
  que se relee como ese bloque en cuanto deja de ir pegado a texto. También un marcador
  `<!-- kanban -->` de un tablero inválido. Es lo que hace que el markdown ambiguo necesite dos
  guardados para el punto fijo.
- **Fórmulas:** un párrafo que es solo un `$$…$$` inline vuelve como bloque, y las líneas de texto que
  empiezan por `$$` y encuentran su cierre, también. Un `$$…$$` con un backtick suelto antes de otro
  backtick de su línea se escribe con `\lq`. En una cita, las líneas en blanco de un bloque pierden sus
  espacios.
- **Tabla con anchos cuyo separador quedaría alineado con la cabecera:** el escritor suma un guion a la
  última columna con ancho (resta en 80) → vuelve 0,5em más ancha, estable desde ahí (ver
  `.agents/context/note-format.md` § "Tablas: ancho de columna (cuerpo de sección)").
- Otras: § "Ambigüedades de los fences anidados", `++`/`==` que ya eran sintaxis al abrir la nota
  (§ "Subrayado y resaltado: reglas de flanqueo"), líneas en blanco al final de un bloque de código y
  espacios finales del código.
