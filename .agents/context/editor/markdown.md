# Editor: marcas y bloques markdown (round-trip md↔html)

## Patrones y decisiones de arquitectura

> **Las notas de estilo de este fichero describen componentes concretos, no son plantilla.** Que un
> menú use «la superficie de `.cv-menu`» o un chip «el alto del badge de fecha» explica esa pieza; no
> obliga a que la siguiente se parezca. Para diseñar UI nueva: los principios
> de la skill `noteflow-features` § «Diseñar UI nueva: proceso y principios». Lo que sí se reutiliza es
> la mecánica (posición, foco, cierre, teclas).

## Editor: marcas y bloques markdown (round-trip md↔html)
El editor TipTap (`src/components/Editor/Editor.tsx`) registra las extensiones **una a una** (sin
StarterKit). Las que definen el **esquema** (nodos, marcas, atributos) viven en
`src/components/Editor/editorExtensions.ts` (`schemaExtensions()`); `Editor.tsx` las expande y solo
añade encima las de comportamiento (historial, placeholder, búsqueda, slash, autocierre). El harness
de round-trip construye el esquema con esa misma lista, así no puede divergir de la app: **toda
extensión que cambie el esquema va ahí**. Todo elemento soportado **round-trippea** por
`src/lib/markdownHtml.ts`, fuente única de verdad de la conversión, que debe mantenerse **simétrica**
(y lo vigila `tests/lib/editorRoundTrip.test.ts`, ver "Harness de round-trip" abajo): marcas inline en
`inlineToHtml` (vive en `src/lib/markdownInline.ts`, hoja compartida con `kanban.ts` para no crear
ciclos) / `inlineElToMd`, bloques en el bucle de `htmlFromMarkdown`/`blockElToMd`. Las mismas
funciones las usan los previews (vista de nota, tarjeta de preview, panel de la vista de contenido), así que un elemento nuevo aparece también en ellos sin
código extra (estilo por selector `.prose-editor .ProseMirror …` en `index.css`).
- **Markdown plano (notas vinculadas):** `htmlFromMarkdown(md, { plain: true })` + `schemaExtensions({ plain:
  true })` no leen ni producen la sintaxis propia de NoteFlow (kanban, `++`, `==`, 📅⏰🔺, pills de relación):
  queda como texto. Opción `imageSrc` solo para previews de solo lectura. Detalle en "Notas vinculadas".
- **El salto de línea que termina el texto no es un `<br>`** (QA 4fi3d, 2026-11-22): en el nivel superior,
  `markdownBlocksToHtml` quita **un** `\n` final (no dos o más: esos son líneas en blanco). Un fichero que
  acaba en salto (otro editor, el CLI, un LLM) dejaba un `<br>` al final de la última tarea/párrafo — una
  línea de altura doble con las etiquetas desplazadas — que el guardado ya no escribía (un salto al final
  del documento es ambiguo: `ambiguity()` en `tests/helpers/docFuzz.ts`). Lo guardado no cambia, **salvo
  si el texto acaba en una cita**: `"> quote\n"` se guardaba como `"> quote\n>"` (una línea de cita vacía
  de más, fantasma) y ahora como `"> quote"` — igual con varias líneas, callouts (`> [!note]`), citas
  anidadas o una tarea citada. Es una mejora (test en `tests/lib/markdownHtml.test.ts`).
- **Bold neutro + highlight de acento (decisión):** la negrita (`**`) ya **no** usa el color de
  acento (`strong { color: inherit }`); el texto en color de acento es una marca aparte, **highlight**
  `==texto==` → `<mark>` (`@tiptap/extension-highlight`, `multicolor` off; `mark { color: var(--accent);
  background: transparent }`). Botón en la toolbar (icono `Highlighter`).
- **Subrayado `++texto++` y resaltado `==texto==` — reglas de flanqueo (decisión):** markdown no tiene
  subrayado; NoteFlow escribe `<u>` como `++…++` (`@tiptap/extension-underline` no tiene input rule:
  teclear `++x++` no convierte al vuelo, sí al recargar). Como `+`/`=` aparecen mucho en texto plano,
  un delimitador solo cuenta si **flanquea** el texto (`flankedMarkRe` en `markdownInline.ts`): el que
  abre no va precedido de letra/dígito ni del propio carácter y lo primero tras su racha no es espacio;
  el que cierra no va seguido de letra/dígito ni del propio carácter (toma los dos últimos de la racha:
  `++Learn C++++`). Así siguen siendo texto `C++`, `C++11 vs C++14`, `C++/C++`, `a++b++`, `a ++ b ++ c`,
  `a == b`, `x==y`, `a === b === c` (antes se subrayaban/resaltaban y el editor guardaba el texto
  destrozado). Se **tolera espacio antes del cierre** porque builds anteriores escribían `++palabra ++`
  (doble click en Windows selecciona el espacio final). Sin subrayado/resaltado **dentro de palabra**.
  - **Spans protegidos en `inlineToHtml`:** antes de las regex de marcas, los code spans (que ahora se
    procesan **primero**: `` `[a](b)` `` es código literal, no un link) y las etiquetas generadas
    (`<img>`, `<a>`, pill de relación) se apartan tras placeholders de uso privado (`\uE000n\uE001`; los
    que ya traiga el texto se apartan a su vez, así no colisionan) y se restauran al final. Arregla
    `` `i++` y `j++` `` en una línea (antes se emparejaban a través de los `<code>` → HTML mal anidado
    guardado como `` `i`++ y ++`j` ``), `` `a*b*c` ``, y `*`/`__`/`++` dentro de URLs.
  - **Vuelta (`inlineElToMd` → `writeInline`/`spreadMarks`/`writeLine`):** los delimitadores
    `++`/`==` se emiten como tokens y se resuelven con la línea completa: una marca que cruza un
    `<br>` se cierra y reabre; el espacio de los bordes sale fuera (`<u>word </u>` → `++word++ `); y la
    línea se **relee** como la lee el parser (`readInline` + `flankedMarkPairs`, ver "Escapes con barra
    invertida" abajo). Un `++`/`==` literal que se leería como marca lleva barra (`<u>a++ b</u>` →
    `++a\++ b++`; `++x++` tecleado → `\++x++`); una marca que aun así no volvería igual (dentro de
    palabra, o emparejada con el delimitador de otra marca) se escribe **sin delimitadores** — se
    pierde el formato, nunca el texto.
  - **Ambigüedades que quedan:** markdown que ya **es** sintaxis válida al abrirlo (`++i … i++` en
    prosa sin backticks escrita por otra herramienta, `a ++b ++ c` de builds antiguos → "b " subrayado,
    se guarda `a ++b++  c`) se lee como marca; marcas de distinto tipo cruzadas (`++a ==b++ c==`) dan
    HTML mal anidado (como ya pasaba con `**`/`*`). Tests en `tests/lib/markdownInline.test.ts`. No hay
    espejo de este parser en `cli/`/`electron/`; la app móvil (repo aparte) debe aplicar la misma regla
    si interpreta `++`/`==`.
- **Escapes con barra invertida (2026-11-22; antes no había ninguno):** lo que se ve en el editor es lo
  que se guarda y lo que vuelve al reabrir. Antes `a*b c*d` tecleado (o una celda `*capital* | x`
  pegada de una hoja de cálculo) se guardaba tal cual y al recargar salía en cursiva; igual `__init__`
  (negrita), un par de backticks (código), `[a](b)` (enlace), `~~x~~`, `++x++`, `==x==`.
  - **Lectura (`markdownInline.ts`):** `INLINE_ESCAPABLE` = `` ` * _ ~ [ ] ! + = ``. `\*` es un `*`
    literal; **solo** ante esos caracteres, así una barra ante cualquier otra cosa es texto
    (`C:\Users\me`, `\\server\share` se leen tal cual). Ante uno de ellos las barras se emparejan
    (`\\*` = `\` + un `*` que sigue siendo sintaxis; `\\\*` = `\*`). `inlineLiteralSpans` lee code
    spans y escapes de izquierda a derecha **antes que nada** (un backtick escapado no abre código; dentro
    de un code span no hay escapes: `` `C:\` `` es código). El escape se aparta con su fuente, así que
    en URLs y `src` de imágenes se reescribe exacto (`[a](C:\_x)`).
  - **Escritura (`markdownHtml.ts` → `writeLine`):** cada línea (los `<br>` las separan; en un heading
    los breaks pasan a espacio **antes** de escapar) se escribe y se **relee con el parser**
    (`readInline`: replica en posiciones code spans/escapes → imágenes/relaciones/enlaces → `***`,
    `**`, `*`, `__`, `~~` → `++`/`==`, enmascarando lo que el parser aparta). Mientras un carácter del
    texto se lea como sintaxis, lleva barra y se relee: un backtick que abre/cierra un code span, el `[`
    (o el `!` ante un enlace) que empieza un enlace/imagen, el `*`/`_`/`~` consumido como delimitador
    (con el resto de su racha: `\_\_init\_\_`), el primer `+`/`=` de un par que la línea no pretendía.
    Además siempre: un `]` dentro del texto de un enlace o pill, y una `\` del texto **ante un carácter
    escapable** se dobla (`C:\_x` → `C:\\_x`, `¯\\_(ツ)_/¯`); ante cualquier otro, tal cual.
    **Solo lo necesario:** `snake_case`, `a * b`, `5*3`, `a__b`, `~5`, un backtick suelto (`it`s`),
    `[x]`, `C++`, `a == b`, URLs y rutas se escriben tal cual; una nota que no necesitaba escapes se
    guarda idéntica. Garantía probada (fuzz en `tests/lib/markdownEscapes.test.ts`, con el esquema real,
    documento → .md → documento): texto lleno de caracteres de sintaxis, con y sin marcas, en párrafos y
    celdas, vuelve **igual**. Lo que NO prueba ese fuzz: partir de markdown arbitrario (.md → editor →
    .md). Medido aparte (sondeo de 6000 semillas con `\`, `\\`, `*`, `_`, backticks, enlaces, `++`, `==`,
    `C:\_`, `{width=N}`, emojis): llega a punto fijo en el segundo guardado, pero **puede perder texto**
    cuando el texto de un enlace se empareja con delimitadores de fuera (`[*](x)…*`, `[~~](x)…~~`,
    `w[==](x)+…===` pierden el enlace) — la ambigüedad conocida de las marcas cruzadas, igual que antes
    de los escapes.
  - **Notas vinculadas (Markdown plano):** `htmlToMarkdown(html, { plain: true })` no escapa
    `++`/`==` (ahí son texto). `Editor.tsx` lo pasa (`{ plain }`) en **todas** sus llamadas: el
    normalizador de `setLinkedNormalizer`, `saveContent`, el snapshot del historial y la comparación /
    normalización de `syncExternalContent` — deben ir siempre con la misma opción, o
    `preserveUnchangedBlocks` y el "nada cambió" compararían serializaciones distintas. Las demás
    llamadas (`kanbanCommands`, `agentSend`, `notionHtml`) nunca escriben en una nota vinculada
    (su esquema plano no tiene tableros ni tareas de agente; el import crea notas propias).
  - **Efectos conocidos:** una nota existente con `\X` (Obsidian, un LLM, el CLI) ahora muestra `X`
    — correcto en markdown —; pero un texto viejo escrito en el editor que contenía literalmente
    `\_`/`\*`/`\[`… (p. ej. la ruta `C:\dir\_x` fuera de código) pierde esa barra al abrirse y, si se
    edita esa sección, se guarda sin ella. La búsqueda va sobre el markdown crudo: `__init__` no
    encuentra `\_\_init\_\_`. Escapes de **bloque** (`\#`, `\-` a principio de línea) no existen: ver
    "Texto que parece sintaxis de bloque" en las ambigüedades.
- **Tareas multilínea — anotaciones en líneas de continuación:** el serializador escribe 📅⏰🔺 en la
  **primera** línea; el parser recupera de una línea de continuación (formato de builds antiguos) solo
  los **tipos que la tarea aún no tiene**. Si ya tiene ese tipo, la anotación de la continuación es
  texto del usuario y se queda tal cual (`- [ ] Ship 📅2026-01-02` / `was 📅2025-12-20 before slip`;
  antes se cortaba y se perdía). Tests en `tests/lib/markdownHtml.test.ts`.
- **Blockquote / cita (`> texto`, estilo VSCode):** `@tiptap/extension-blockquote` (contenido
  `block+`: dentro puede haber listas, código, headings, tablas, citas anidadas). Round-trip exacto:
  `blockElToMd` serializa los bloques de la cita como markdown normal y prefija cada línea con `> `
  (línea vacía → `>`), quitando **solo** el separador `\n\n` del último bloque (antes quitaba todos
  los `\n` finales y se perdían hard breaks/párrafos vacíos al final de la cita); `mdBlockquoteToHtml`
  quita el `> ` de cada línea y **parsea el resto como markdown propio** (recursión de
  `markdownBlocksToHtml`; dentro de una cita **no** se detectan tableros kanban — `quoteDepth` — porque
  el esquema los sacaría de la cita: sus marcadores siguen siendo texto citado). Antes solo entendía párrafos: una lista, código o heading dentro de una
  cita (que el editor sí escribía) volvía como texto plano `- a`/```` ``` ````. Para citas de solo
  párrafos el resultado es el de siempre (`> a\n> b` → un `<p>` con `<br>`, `>` vacío → nuevo
  párrafo); con varias líneas `>` vacías seguidas ahora cuentan como en el nivel superior (párrafos
  vacíos / hard break) en vez de colapsarse. Estilo: borde izquierdo del color
  `--code-accent` (fallback `--accent`; personalizable — ver "Colores del editor") + texto atenuado.
  Botón en la toolbar (icono `Quote`). La cita **no tiene atajo de teclado** (`Quote` en `editorExtensions.ts` vacía el `Mod-Shift-b` de TipTap); se
  crea con el botón de la toolbar o la regla `> `. **Ctrl/Cmd+Shift+B = bloque de código**, enlazado en
  el keymap de la extensión (`CodeBlock`, junto al `Mod-Alt-c` de TipTap), no en un `onKeyDown` del
  wrapper: antes ambos disparaban y el bloque salía envuelto en una cita (`> ``` …`). Dentro de una cita
  crea el bloque dentro de la cita; en un ítem de lista lo saca de la lista (`setNode` → `clearNodes`,
  igual que la toolbar). Tests en `tests/lib/editorShortcuts.test.ts`.
- **Bloque de código — aspecto (`index.css`, `.prose-editor .ProseMirror pre`):** borde fino uniforme
  de 1px (`--border`), **fondo = el del editor** (`--bg-editor`, la superficie del `<main>` de
  `App.tsx`), radio 6px y padding ajustado y simétrico (`0.7rem 0.9rem`): **no se reserva hueco** para
  los botones. Sin borde izquierdo de acento (ya no usa `--code-accent`). El `pre code` mide **1px más
  que el código inline** (`calc(0.85em + 1px)`; 12px en el chat, 11px en el grid). Overrides con scope: el chat
  (`.chat-md`, padding propio) y el grid del overview (`.note-grid-body`, sin borde y fondo tenue).
- **Bloque de código — botones y selector de lenguaje (`CodeBlockWithCopy.tsx`):** el NodeView de
  `CodeBlockLowlight` pinta dos chips flotantes (`.code-block-btn`, radio 6px, fondo `--bg-2` +
  borde + sombra): a la izquierda el lenguaje actual (el detectado como «Python · auto» si `language`
  es null, ver abajo) y a la
  derecha Copy. **Ambos solo aparecen en hover** del bloque (`opacity:0` + `pointer-events:none` en
  reposo; también visibles con `:focus-visible`) y quedan **centrados sobre el borde superior**
  (`top:0` + `translateY(-50%)`), tapándolo. Son
  **hermanos del `<pre>`** dentro del wrapper (`.code-block-node`, `position: relative`), no hijos: así
  el `overflow-x:auto` del `pre` no los arrastra al hacer scroll horizontal (el margen del `pre` colapsa
  a través del wrapper, así que su borde superior coincide con el del `pre`). Mientras el dropdown está
  abierto el wrapper lleva `is-menu-open` y los botones siguen visibles (el ratón sale del bloque para
  llegar al menú portalado). El botón izquierdo abre un dropdown
  (portalado a `document.body` con `createPortal`, `position: fixed` para no recortarse con el
  `overflow-x:auto` del `pre`) con buscador + "Auto-detect" (fija `language=null`, muestra atenuado el
  detectado) + "Plain text" (fija `language='plaintext'` → ```` ```plaintext ````) + los lenguajes de
  `extension.options.lowlight.listLanguages()` (se filtra `plaintext`, ya cubierto por "Plain text"),
  ordenados por label legible (`LANGUAGE_LABELS`, fallback = capitalizar id). **Se guarda siempre el id
  real de lowlight** en `node.attrs.language` (no el label) para no romper resaltado ni round-trip.
  Posiciona el dropdown `fixed` directamente desde `getBoundingClientRect()` del botón (clampeado al
  viewport tras medirse); cierra con click-fuera y Escape. No toca `markdownHtml.ts` ni el formato. Estilos `.code-lang-*` en
  `index.css`.
- **Autodetección del lenguaje (`src/lib/codeLanguage.ts`, 2026-11-22):** un bloque **sin lenguaje**
  se resalta con el que devuelve `detectCodeLanguage(texto)`, y si devuelve `null` se queda como texto
  plano. Es **solo de visualización**: no escribe `language` en el nodo ni en la nota (el fence sigue
  pelado; sin churn de sync al abrir notas viejas). Mecánica: `editorExtensions.ts` envuelve la
  instancia de lowlight con `withLanguageDetection`, que sustituye `highlightAuto` (el plugin de TipTap
  lo llama exactamente para los bloques sin lenguaje) por `highlight(detectado | 'plaintext')`. Se
  descartó el `highlightAuto` de lowlight: en fragmentos cortos su relevancia es mínima y ruidosa (prosa
  → CSS/R/C#, JS → SCSS). El detector es **heurístico y conservador**: JSON por `JSON.parse`, YAML por
  forma (todas las líneas `clave: valor`/`- ítem`, ≥2 claves y algo anidado), y para el resto reglas
  regex con peso por lenguaje (cada una cuenta una vez); gana el primero solo con puntuación ≥2 y
  ventaja ≥1 sobre el segundo (empate → `null`). TypeScript hereda la puntuación de JS si tiene alguna
  señal propia (y C++ la de C). Palabras clave SQL solo en mayúsculas (la prosa «select one from…» no
  cuenta). Comandos de shell (`isShellCommandLine`): muchos son palabras («export the report», «touch
  base», «git is great»), así que una línea solo cuenta sin palabras de prosa fuera de las comillas y
  si empieza por una herramienta que no es palabra (`npm`, `cd`, `sudo`…), por `git <subcomando>`, o
  por un comando-palabra (`echo`, `export`, `rm`…) con un token de comando (flag, ruta, `|`/`&&`,
  `$var`, argumento entre comillas, extensión, asignación). `:=` solo pesa 1 (necesita otra señal de
  Go) y un `if/for…:` de Python solo cuenta con cuerpo indentado debajo. Analiza los primeros 5000 caracteres; caché de 64 textos compartida entre el resaltado y el
  chip. "Plain text" explícito se guarda como `plaintext` (`isPlainTextLanguage` acepta también
  `text`/`txt`/`plain`) para apagar la detección. Sin `.has-language` en el `<pre>` (texto plano) el
  CSS fuerza color uniforme. Tests en `tests/lib/codeLanguage.test.ts` (casos de código y de texto que
  debe quedar plano).
- **Orden de detección de bloque** (`blockKind`, única función que lo decide; la usan el render y
  `groupBlocks`): code fence → heading → HR → kanban → lista → blockquote → tabla → párrafo (un
  prefijo `>` no choca con bullets/ordenadas/headings; un bloque que empieza por `<!-- kanban -->`
  pero no es un tablero válido sigue cayendo a párrafo). Pipeline: pre-pasadas `isolateCodeFences` →
  `isolateKanbanBlocks`, split por `\n\n`, **`groupBlocks`** (reagrupa listas y recoloca el `\n`
  impar, ver "Listas…" y "El `\n` impar…" abajo) y `blockToHtml` por bloque.
- **Bloques pegados a un heading o a una tabla (markdown externo/LLM):** una línea heading dentro de
  un bloque de párrafo (`## Título\n- a`) **corta el bloque**: lo de encima y lo de debajo se
  clasifican como bloques propios (`blockToHtml`), que es justo como se releen tras guardar (el
  serializador separa el heading). Antes lo de debajo quedaba como texto del párrafo y en el
  siguiente guardado+reapertura se convertía en lista/tabla/HR (no idempotente). Igual en tablas:
  las filas llegan hasta la **primera línea sin `|`**; lo pegado debajo es un bloque propio. Antes
  `mdTableToHtml` **descartaba** las líneas sin `|` del bloque (pérdida de texto: el texto que un LLM
  pega justo tras una tabla desaparecía al abrir y guardar).
- **Code fences pegados a otro contenido (`isolateCodeFences`):** el code fence solo se detecta como
  **primera línea de un bloque**, y los bloques se cortan por `\n\n`. Por eso, antes del split, una
  pre-pasada por líneas:
  1. **Empareja** fences de izquierda a derecha: apertura = línea en columna 0 que empieza por
     ```` ``` ````; su cierre = la **primera** línea posterior en columna 0 que es solo ```` ``` ````;
     las líneas entre medias son contenido (no aperturas). Una apertura sin cierre no se empareja y
     **no se toca** (el resto de su bloque es código, como siempre). Los fences indentados (dentro de
     un ítem de lista) no se consideran. **Racha de cierre:** las líneas ```` ``` ```` sueltas pegadas
     justo tras un cierre, si la racha termina en línea vacía o fin de texto, son parte del cierre de
     ese mismo bloque y **no abren** par (ver "Bloque que termina en un snippet anidado" abajo).
  2. Las líneas vacías dentro de un par pasan a ser el centinela `FENCE_BLANK` (se borra al pintar el
     `<pre>`), para que el split no parta el código.
  3. Asegura un **límite de bloque antes de la apertura** de cada par (`ensureBlockStart`: añade una
     línea vacía solo si el fence va **pegado** a la línea de encima; tras una racha impar de `\n` el
     `\n` sobrante lo recoloca `groupBlocks` como hard break del bloque de encima).
  4. El bloque de código llega, como siempre, hasta el **último** cierre de su bloque `\n\n` (no el
     primero); solo si tras ese último cierre hay contenido pegado (sin línea en blanco) se añade un
     límite ahí.

  Por qué el **último** cierre: `blockElToMd` siempre escribe fence de 3 backticks, así que un bloque
  de código cuyo contenido tiene sus propias líneas ```` ``` ```` (un snippet de README) se serializa
  como **fences anidados** (```` ```md ```` / ```` ```js ```` / `foo` / ```` ``` ```` / ```` ``` ````).
  Cerrar en el primer cierre perdería esas líneas y el editor guardaría la estructura rota en la
  siguiente edición. Ambigüedad resultante (aceptada): dos fences pegados sin línea en blanco
  entre ellos se leen como **un** bloque con el segundo fence dentro.

  Resultado: un párrafo, un fence y una tarea sin líneas en blanco entre ellos (típico del LLM en el
  chat) dan párrafo + código + tarea en vez de meter la tarea dentro del código o el fence dentro del
  párrafo. El markdown **bien separado** (cada bloque termina en exactamente `\n\n` y un fence acaba en
  su línea de cierre, que es lo normal en lo que emite `htmlToMarkdown`, fences anidados incluidos) se
  pinta **igual que antes** de esta pre-pasada, sin `<p></p>` espurios, salvo el arreglo del bloque que
  termina en snippet anidado (abajo). Diferencias conocidas, todas en casos que antes ya salían mal:
  - **Dos o más líneas vacías seguidas** dentro de un fence ahora se conservan (antes partían el bloque).
  - Un párrafo que acaba en hard break justo antes de un fence (`a\n` + `\n\n` → racha impar de `\n`):
    antes el fence salía como texto; luego salía `<p></p>` + código (se perdía el break y aparecía un
    párrafo vacío); ahora vuelve exacto: `a<br>` + código (ver "El `\n` impar…").
  - Las líneas vacías al **final** del código se descartan al leer (antes se quitaban al guardar: el
    `FENCE_BLANK` se borraba después del `trimEnd()` y el código cambiaba entre aperturas).
  - Líneas que son literalmente ```` ``` ```` en columna 0 dentro de un párrafo o ítem de lista (soft
    breaks) y que se emparejan entre sí: antes eran texto; ahora se aíslan como bloque de código.

  **Bloque que termina en un snippet anidado (racha de cierre):** si el contenido de un bloque de
  código **termina** en una línea ```` ``` ```` suelta, se escribe `…` / ```` ``` ```` / ```` ``` ````
  + `\n\n`. Antes, esa última ```` ``` ```` (el cierre real) se tomaba como apertura y se emparejaba
  con el siguiente fence de la sección **aunque hubiera líneas en blanco entre medias**, fusionando
  todo lo de en medio en un único bloque de código que el editor guardaba así en la siguiente edición
  (pérdida de estructura). Ahora, al emparejar, las ```` ``` ```` sueltas pegadas tras un cierre cuya
  racha acaba en línea vacía/fin de texto **no abren par**: el bloque llega hasta la última de ellas
  (coherente con "hasta el último cierre de su bloque `\n\n`"). Si la racha va seguida de contenido
  sin línea en blanco, se empareja como siempre (el bloque continúa). Una ```` ``` ```` suelta que
  **no** va pegada a un cierre sigue abriendo un par que puede cruzar líneas en blanco (es el fence
  normal `para` / *blank* / ```` ``` ```` / `a` / *blank* / `b` / ```` ``` ````).

  **Ambigüedades que quedan** (inherentes a escribir fences anidados con 3 backticks; no se cambia el
  formato en disco por los 3 espejos desktop/CLI/móvil). Las conocidas, **no** es una lista exhaustiva:
  - **Coste de la racha de cierre (nuevo):** se dispara cuando el contenido del código tiene **dos
    líneas ```` ``` ```` sueltas seguidas, luego una línea en blanco y más contenido** antes del cierre
    real. En la práctica: anidamiento de **3 niveles**, o un snippet suelto que empieza por línea en
    blanco pegado justo tras otro snippet. Es indistinguible del caso arreglado. Consecuencias (en
    HEAD esto hacía bien el round-trip):
    - Sin más fences en la sección (```` ```md ```` / `a` / ```` ``` ```` / ```` ``` ```` / *blank* /
      `b` / ```` ``` ````): código `a` + ```` ``` ```` y un párrafo `b` + ```` ``` ````.
    - **Con otro fence más adelante** (… `b` / ```` ``` ```` / *blank* / `q` / *blank* /
      ```` ```py ```` / `x` / ```` ``` ````): la ```` ``` ```` que queda bajo `b` abre un par con el
      cierre del bloque posterior y **fusiona todo lo de en medio** en un bloque de código sin
      lenguaje (código `a` + ```` ``` ````, `<p>b</p>`, y un código sin lenguaje con la línea vacía,
      `q`, la línea vacía, ```` ```py ```` y `x`). Es el mismo tipo
      de fusión que el bug arreglado, pero aquí sobre contenido que antes sí hacía bien el round-trip.
    - Balance: mejora neta. Con anidamiento de **2 niveles** (el caso realista: un snippet de README
      dentro de un bloque `md`), el fuzz del reviewer solo encontró arreglos y ninguna rotura.
  - **Snippet anidado seguido de línea en blanco y más texto dentro del mismo bloque** (igual que
    antes; probablemente la más común): ```` ```md ```` / ```` ```js ```` / `foo` / ```` ``` ```` /
    *blank* / `text` / ```` ``` ```` da código `md` con ```` ```js ```` + `foo` (se pierde el cierre
    anidado) y un párrafo `text` + ```` ``` ````.
  - Un snippet anidado que **abre con ```` ``` ```` suelto** y tiene líneas en blanco dentro se parte
    en código vacío + párrafos (igual que antes).
  - Bloque que termina en snippet anidado con contenido **pegado** detrás (sin línea en blanco; no lo
    escribe NoteFlow, solo markdown externo/LLM) y otro fence más adelante: sigue fusionando (igual
    que antes).
  - Fences de 4 backticks: la apertura cuenta como fence de 3 con lenguaje `` `md `` y la línea de 4
    nunca cierra. `~~~` no es fence. (Igual que antes; solo afecta a markdown externo.)

  Tests en `tests/lib/markdownHtml.test.ts`.
- **Tablero kanban en la nota (`src/lib/kanban.ts`).** Formato en disco + round-trip md↔html (abajo)
  y editor rich (nodo TipTap + NodeView React, ver "Tablero kanban: editor" justo después).
  Formato (markdown plano dentro del `.md` de la sección; puede haber varios por sección):
  ```md
  <!-- kanban done="Done" -->
  - Todo
    - [ ] Design the NodeView 📅2026-10-12 🔺high
      - sub-bullet (se conserva literal como `extra` de la tarjeta)
  - Done
    - [x] Pick the format
  <!-- /kanban -->
  ```
  - Marcadores en columna 0. Atributos del de apertura = string crudo (`attrs`) que se reescribe
    **literal**; v1 solo interpreta `done="<columna>"` (valores con `& " < >` como entidades). Columna
    = `- nombre` en columna 0 (texto plano; `-` solo = nombre vacío). Tarjeta = tarea con **2
    espacios** exactos (`  - [ ]`/`  - [x]`) con las anotaciones 📅⏰🔺 (mismo orden de escritura que
    `listElToMd`, helper compartido `taskAnnotationsToMd`). Líneas más indentadas (≥3 espacios o tab)
    = `extra` de la tarjeta anterior, literal. Líneas en blanco dentro: se toleran, no se emiten.
  - **Nunca destroza contenido:** si algo entre los marcadores no encaja (párrafo, bullet que no es
    tarea, indentación rara, lista ordenada, tarjeta antes de columna, extra bajo columna, otro
    marcador…), `parseKanbanMarkdown` devuelve `null` y la región se pinta **exactamente como antes**
    (los marcadores como texto literal). Apertura sin cierre: intacta. La normalización que sí hace un
    tablero válido es solo de forma: espacios de marcadores/nombres, orden de anotaciones (al final),
    líneas en blanco internas fuera, y límites `\n\n` antes/después del tablero.
  - **`isolateKanbanBlocks`** (pre-pasada, **después** de `isolateCodeFences`: necesita saber qué
    líneas son código, y eso solo queda fijado tras aislar fences). Calcula las líneas de bloques de
    código (`codeBlockLines`: línea ```` ``` ```` al inicio del texto o tras una línea vacía, hasta la
    siguiente línea vacía — la misma regla que aplican `ensureBlockStart`/`groupBlocks`) e ignora
    aperturas dentro de código. Empareja cada apertura con
    el **primer** cierre posterior; solo si la región parsea como tablero asegura límite de bloque
    antes/después (solo donde falta) y protege sus líneas vacías con el centinela `FENCE_BLANK`. Si no
    parsea, salta esa apertura y sigue en la línea siguiente (una apertura posterior puede formar un
    tablero válido con ese mismo cierre). Un ```` ``` ```` pegado justo tras el cierre (fence sin
    pareja) haría código al separarlo → ese tablero se deja como texto.
  - **Ambigüedad heredada (aceptada):** un tablero pegado **entre dos fences** sin líneas en blanco
    queda dentro del bloque de código (regla "hasta el último cierre del bloque" de fences anidados).
    Se conserva literal como código; no se pierde nada.
  - **HTML estructurado** (lo consumen previews/chat ya, y el NodeView de la fase 2). La **fuente de
    verdad** de la vuelta son los `data-*` (`data-name`, `data-md`, …), **no** el HTML interior:
    ```html
    <div data-type="kanban" data-attrs="done=&quot;Done&quot;">
      <div data-kanban-column data-name="Done" data-done="true">   <!-- data-done solo en la columna done -->
        <div data-kanban-column-title>Done</div>
        <ul data-type="taskList">
          <li data-type="taskItem" data-checked="true" data-due data-alarm data-importance data-md="…" data-extra="…">
            <label><input type="checkbox" checked></label><p>…inlineToHtml(md)…</p></li>
        </ul></div></div>
    ```
    `blockElToMd` trata `div[data-type="kanban"]` antes de la bajada genérica a hijos y añade el
    `\n\n` final (`serializeKanbanMarkdown` acaba en el marcador de cierre).
  - **API exportada** (`kanban.ts`): tipos `KanbanBoardData {attrs, done, columns}` /
    `KanbanColumn {name, cards}` / `KanbanCard {md, checked, due, alarm, importance, extra}` (`md` =
    texto sin anotaciones, una línea; `extra` = líneas hijas crudas, `''` = ninguna);
    `parseKanbanMarkdown(block)` (→ `null` si no es tablero), `serializeKanbanMarkdown(data)` (siempre
    re-parseable: aplana saltos de línea, indenta extras mal indentados; `done` manda y se sincroniza
    en `attrs` con `setKanbanAttr`), `kanbanDataToHtml(data)`, `kanbanDataFromElement(el)`,
    `getKanbanAttr`/`setKanbanAttr`, `KANBAN_OPEN_RE`/`KANBAN_CLOSE_RE`. `looksLikeMarkdown` detecta
    la línea de apertura (pegar un tablero pasa por `htmlFromMarkdown`).
  - `kanbanDataToHtml` escribe `data-attrs` con `done` ya sincronizado (`setKanbanAttr`), igual que el
    serializador: `kanbanDataFromElement` lee `done` **de `data-attrs`**, así que un `attrs` desfasado
    respecto a `done` (p. ej. tras renombrar la columna done) no puede perder la columna done al guardar.
  - Las alarmas también salen de las tarjetas (`TASK_ALARM_RE` admite indentación). Tests en
    `tests/lib/kanban.test.ts` (incl. fuzz de round-trip); usan un DOM mínimo
    (`tests/helpers/miniDom.ts`, solo entiende la salida de `htmlFromMarkdown`) para correr
    `htmlToMarkdown` en el entorno node de vitest.
- **Tablero kanban: editor (`components/Editor/KanbanBoard.ts` + `KanbanBoardView.tsx`).**
  - **Nodo** `kanbanBoard`: bloque **atom**, `selectable`, no arrastrable por ProseMirror, un único
    atributo `board` (`KanbanBoardData`, JSON-safe). `parseHTML` = `div[data-type="kanban"]` con
    `kanbanDataFromElement`; `renderHTML` devuelve el DOM de **`kanbanDataToHtml`** (no un
    DOMOutputSpec espejo), así `editor.getHTML()` → `htmlToMarkdown` (la ruta de guardado de
    `Editor.tsx`, debounce 400 ms) reescribe exactamente el mismo markdown; vale igual para pegar
    (markdown → `htmlFromMarkdown` → `parseSlice`, o el HTML de copiar un tablero seleccionado) y para
    undo/redo. `renderText` = el markdown (texto plano del portapapeles / `getText`). Test que simula la
    ruta carga → atributo clonado por JSON → render → guardado en `tests/lib/kanbanOps.test.ts`.
  - **Solo en el nivel superior:** grupo propio `topBlock` y el documento se extiende a
    `content: '(block | topBlock)+'` (`TopLevelDocument` en `editorExtensions.ts`). Un tablero dentro de un
    ítem de lista/cita/celda lo tiraría el serializador (`listElToMd` ignora el `div`); así pegar uno
    dentro de una lista parte la lista y lo deja arriba.
  - **NodeView:** todo cambio es una transformación pura de **`src/lib/kanbanOps.ts`** (tests en
    `tests/lib/kanbanOps.test.ts`) aplicada al nodo **vivo** (`editor.state.doc.nodeAt(getPos())`, no al
    closure del render) y escrita con `updateAttributes` → una transacción normal (historial,
    autosave). Las ops devuelven el **mismo objeto** si no cambian nada (sin transacción vacía) y
    mantienen `attrs` sincronizado con `done`. Todo `.kanban-board` lleva `data-kanban-interactive`:
    el `stopEvent` del nodo entrega a React cualquier evento de dentro e `ignoreMutation` es siempre
    true. Mousedown fuera de campos de texto hace `preventDefault` y enfoca la **raíz del tablero**
    (`tabIndex=-1`): no mueve el caret de ProseMirror, cierra/commitea un editor inline por blur, y en
    la raíz `Ctrl+Z`/`Ctrl+Shift+Z`/`Ctrl+Y` llaman a `editor.commands.undo/redo` (ProseMirror no ve
    esas teclas por `stopEvent`); `Esc` selecciona el nodo. El handle de la cabecera ("KANBAN · n
    columns · n cards") hace `setNodeSelection` + `view.focus()` → `Backspace`/`Delete` lo borran como
    cualquier atom. En los textarea inline las teclas sin modificador hacen `stopPropagation` (Enter,
    Backspace… no llegan a los handlers del editor/NoteEditor); las combinaciones con Ctrl/Meta siguen
    burbujeando (atajos globales, tamaño de fuente). Tras aplicar algo desde un menú/picker el foco
    vuelve a la raíz del tablero (Ctrl+Z inmediato); si se descartan, el foco queda donde se clicó.
  - **Sync externo con el tablero enfocado:** el contenido externo se aplica también con el foco en el
    editor (ver "Sync de contenido externo en los editores"; allí también la composición IME). Excepción: con el foco en un
    **campo de texto** de un widget de NodeView (textarea/input de una tarjeta abierta:
    **`widgetFieldHasFocus`** en `src/lib/editorFocus.ts`, solo si `document.hasFocus()`), el borrador
    vive en React fuera de ProseMirror y no se reemplaza el documento: se marca como diferido y se
    reintenta en `focusout` del DOM del editor (tras un `setTimeout(0)`, después del commit por
    `onBlur` del campo) y en `blur` de la ventana. Si mientras tanto hay una edición local (Enter en el
    compositor commitea y deja el campo abierto), `saveContent` funde primero lo diferido (merge) antes
    de guardar — si no, se guardaría el documento viejo encima. Con el foco en la **raíz** del tablero
    no se difiere (no hay borrador; diferir dejaría que la siguiente operación del tablero guardase lo
    viejo). Los popups portalados a `<body>` no cuentan, pero al aplicar devuelven el foco a la raíz.
  - **Handlers del wrapper de `Editor.tsx`** (`onPaste`/`onDrop` de imágenes) **ignoran** eventos nacidos en widgets de NodeView o sus popups
    (`isEditorWidgetTarget`: `[data-kanban-interactive]`, `.kanban-menu`, pickers de tarea): actúan
    sobre la selección de ProseMirror, que puede ser una NodeSelection del propio tablero (pegar una
    captura la reemplazaba). Un drop de ficheros sobre el tablero solo hace `preventDefault` (que el
    navegador no abra el fichero); pegar texto en un campo de tarjeta es nativo.
  - **Semántica de la columna done** (atributo `done`, en `kanbanOps`): mover una tarjeta **a** la
    columna done la marca, sacarla la desmarca; marcar el checkbox la mueve al **final** de la done;
    desmarcar una que está en la done la mueve al **final** de la primera columna no-done; sin columna
    done el checkbox solo alterna. Renombrar la done mantiene `done`; borrarla lo limpia. Los nombres de
    columna se hacen **únicos** (sufijo " 2"…) al añadir/renombrar: el nombre identifica la columna done.
  - **Texto de tarjeta:** `md` nunca lleva anotaciones; el editor inline (Enter guarda, Esc cancela,
    blur guarda; una tarjeta **nueva** vacía no se crea; el compositor sigue abierto tras Enter para
    encadenar tarjetas) pasa el texto por `applyCardText`, que aplana a una línea y saca 📅⏰🔺 tecleados a
    sus campos. Se pinta con `inlineToHtml` (vía `innerHTML`: por eso `inlineToHtml` escapa `"` en los
    valores de atributo — `src`/`alt`/`href`/ids de relación — y una URL no puede inyectar atributos;
    `getAttribute` lo decodifica al volver a markdown, round-trip intacto) (negrita, links, highlight, pills de relación: click en una
    pill navega con `navigateToSection`; click en un link lo abre el handler de links de `Editor.tsx`).
    Fecha e importancia con los mismos componentes/clases (`TaskDueBadge`, `task-importance-dot`) que las tareas y dos
    pickers separados (`DeadlinePopover`/`ImportancePopover` de `TaskPickers.tsx` + helpers `taskBadge.ts`);
    las tareas usan en cambio el menú único `TaskMenuPopover` (ver "Editor: menú de tarea"). `extra`
    se conserva sin editar: chip "≡ n" con tooltip (editable en modo texto).
  - **Drag & drop** propio con pointer events (sin dependencia nueva; HTML5 DnD descartado: el drop lo
    intercepta ProseMirror y el ghost nativo es feo). Umbral 4 px; ghost portalado a `<body>`
    (`position: fixed`, se mueve con `transform` sin re-render), la tarjeta/columna origen queda
    atenuada; línea neón de drop (`.kanban-drop-line` / `.kanban-column-drop-line`); el hit-test va en
    un bucle rAF que además auto-scrollea el tablero (horizontal) y el editor (vertical) cerca de los
    bordes. Soltar donde ya estaba = no-op sin indicador. `Esc` cancela; el click posterior al drop se
    traga (capture, una vez). Columnas: se arrastran por la cabecera. Constantes y helpers
    (umbral, auto-scroll vertical, `verticalScroller`, `swallowNextClick`) compartidos con el drag de
    tareas y el de asas de tabla en `components/Editor/pointerDrag.ts` (ver "Editor: mover tareas" y
    "Editor: controles de tabla").
    **Coordenadas:** `clientX/Y`, `getBoundingClientRect()` y los px del ghost/indicadores comparten
    espacio (el zoom de UI es nativo, ver "UI text size"), así que se comparan sin conversión.
  - **Ancho (decisión del usuario):** el tablero **no** respeta la columna Readable: el wrapper
    (`.node-kanbanBoard`, hijo directo de `.ProseMirror`) anula el padding horizontal del editor con
    márgenes negativos, que `index.css` expone como vars en `.prose-editor .ProseMirror`
    (`--pm-pad-l`, `--pm-pad-r`, `--pm-bleed-r` = cuánto puede invadir el padding derecho: 0 con el
    índice visible para no pasar bajo sus rayitas; el sticky define sus propios valores). El scroller
    interno del tablero repone ese padding, así la primera columna se alinea con el borde izquierdo del
    texto en Full. Columnas de ancho fijo `--prose-font-size × 19` (~247 px a 13 px); si no caben, scroll
    horizontal **dentro** del tablero (el scroller de la nota sigue `overflow-x: hidden`).
  - **Insertar:** slash `/kanban` (o `/board`; `keywords` sin traducir en `SlashCommandItem`) → tablero
    con columnas i18n (To do / In progress / Done, done = la tercera) en el bloque de nivel superior
    actual (reemplaza un párrafo vacío; si no, va detrás — p. ej. detrás de toda la lista) y añade un
    párrafo vacío si quedaría al final del doc. Dentro de una task list de nivel superior aparece además
    **"Convert task list to board"**: ítems de nivel superior → tarjetas de la primera columna
    (estado/anotaciones; hijos → `extra`; ítems vacíos se descartan). La barra del tablero (hover) tiene
    **"Convert to task list"** (todas las tarjetas aplanadas, con estado/anotaciones/`extra`) y **borrar
    tablero** (doble click si tiene tarjetas). Borrar columna con tarjetas pide confirmación **inline en
    el menú** (segundo click): `ConfirmModal` no sirve aquí porque sus atajos escuchan en `window`
    (bubbling) y el `onKeyDown` de `NoteEditor` hace `stopPropagation` para todo lo que nace en su árbol
    React (portales incluidos). Todo es deshacible.
  - **Búsqueda en la nota:** el texto de un atom no tiene nodos de texto para las decoraciones. 
    `SearchHighlightExtension` cuenta los matches de cada tablero con `countKanbanMatches`
    (`src/lib/kanbanSearch.ts`: títulos de columna + texto renderizado de las tarjetas, por tramo de
    texto entre tags, como la búsqueda normal) y pone **una decoración de nodo** por tablero con
    `{query, caseSensitive, active}` en su spec; el NodeView la recibe en `decorations` y pinta los
    `<span class="nf-search-match">` con `highlightHtml` (misma función → el conteo no puede divergir).
    Next/prev sobre un match de tablero no mueve la selección; `InNoteSearchBar` centra el
    `.nf-search-match-active` (y desplaza el `.kanban-scroll` en horizontal si hace falta, ver
    "Búsqueda en nota"). Tests en `tests/lib/kanbanSearch.test.ts`.
  - **Previews:** vista de nota/tarjeta de preview/chat pintan el HTML estático de `htmlFromMarkdown`; el
    CSS de `.prose-editor .ProseMirror div[data-type="kanban"]` lo muestra como mini tablero de solo
    lectura (columnas en fila, compactas, `overflow: hidden`; en `.chat-md` más estrechas). También es
    el fallback si el NodeView aún no se montó.
  - Modo texto (`isRawMode`): intacto (markdown literal). Pendiente/no hecho en v1: metadatos de columna
    (color/WIP/colapsar), editar `extra` en la UI, mover tarjetas con teclado.
- **Invariante del separador de bloque en `blockElToMd`:** cada bloque serializado debe terminar en
  **exactamente `\n\n`** (`htmlFromMarkdown` separa bloques con `split(/\n\n/)`). Ojo con quién pone
  el separador: `tableElToMd` **ya devuelve** su `\n\n` final (el caso `table` no debe añadir nada),
  mientras que `listElToMd` cierra el último ítem con un solo `\n` y por eso el caso `ul`/`ol` sí
  suma `+ '\n'`; el caso kanban suma `+ '\n\n'` (su serializador acaba en el marcador de cierre). Un `\n` de más tras un bloque hace que el siguiente se reparsee con un hard break
  inicial (`<p><br>…`) y el hueco **crece en cada round-trip** guardar/reabrir (bug real con tablas).
  Aritmética que el parser debe invertir: un textblock que acaba en *m* hard breaks escribe *m* `\n`
  extra; toda lista de nivel superior acaba en un `\n` extra (separador); las listas anidadas van
  justo tras su ítem, sin línea en blanco. Así, entre dos listas de nivel superior hay 1 línea en
  blanco de separador + *m* (breaks finales del último ítem, el más profundo); entre ítems hermanos
  de una misma lista, exactamente *m*.
- **Listas: tareas, viñetas y numeradas nunca son hermanas (regla).** En el esquema un `taskList`
  solo contiene `taskItem` y un `bulletList`/`orderedList` solo `listItem`: ítems de distinto tipo
  son **listas consecutivas**. `groupBlocks` (`continueList`) ya no funde todos los bloques de lista
  seguidos: un bloque continúa la lista de encima solo si empieza por un ítem **anidado** (indentado;
  tras cualquier número de líneas en blanco, que son breaks del ítem de encima) o por un ítem de
  nivel superior del **mismo tipo** tras una línea en blanco (el comportamiento de siempre). Un ítem
  de nivel superior de **otro tipo** abre lista nueva y la línea en blanco anterior es el separador,
  no un break. `renderMdListItems` agrupa los hermanos consecutivos por tipo en listas separadas (a
  cualquier profundidad), así el HTML ya es el documento que construye ProseMirror. **Bug real
  arreglado:** `- [ ] a` / *blank* / `- b` / *blank* / `- [ ] c` se fundía en un `taskList` con un
  `<li>` normal dentro y cada ítem recibía un `<br>` final (línea fantasma); ProseMirror lo partía en
  3 listas, el serializador escribía otra vez el mismo markdown y la línea volvía aunque el usuario
  la borrase (y sin borrarla, cada guardado añadía otra: `\n\n\n`). Tampoco `- [ ] a\n- b` se
  convierte ya en dos tareas. En anidadas no hay separador: todas las líneas en blanco antes de un
  hermano de otro tipo son breaks del ítem de encima (como escribe `listElToMd`).
  - `- [x](url)` (viñeta que empieza por un link con texto `x`) ya no se lee como tarea marcada: tras
    `[ ]`/`[x]` se exige espacio o fin de línea (el resto de parsers de tareas — kanban, alarmas — ya
    lo exigían). Consecuencia: `- [ ]foo` (sin espacio) es ahora una viñeta con texto `[ ]foo`.
  - **`[ ] ` tecleado al principio de una viñeta / ítem numerado** se convierte en tarea al vuelo
    (`listItemTaskInputRule.ts`, input rule de `DeadlineTaskItem`, port de la del móvil): antes se
    veía `[ ]` literal y `listElToMd` lo guardaba como `- [ ] …`, que al reabrir era tarea. La regla
    de serie de TipTap (wrapping) no puede: un `listItem` empieza por párrafo. Parte la lista (los
    hermanos siguen en su tipo; la cola numerada reinicia en 1, como en el `.md`) y se une a una lista
    de tareas contigua. Tests en `tests/components/taskItemEditing.test.ts`.
  - **Marcador vacío `- ` (`emptyMarkerIsItem`):** `listElToMd` escribe así una viñeta vacía y una
    cuya primera línea es un hard break (`- ` + el texto en las líneas siguientes). Solo **justo
    debajo de una viñeta hermana** se sigue leyendo como línea en blanco (legado YAML → break del ítem
    de encima, ambiguo); en cualquier otro sitio — primer ítem del bloque, primer hijo del ítem de
    encima, o tras una lista hermana de tareas/numerada — es una **viñeta vacía**. Antes, como primer
    ítem no había ítem de encima y **el texto se perdía** (`- \ntexto\n- b` → `- b`; también tras un
    heading pegado o dentro de una cita). Además el parser nunca descarta líneas: texto antes del
    primer ítem (inalcanzable hoy) sale como párrafo encima de la lista, y tras el marcador se acepta
    tabulador igual que en la detección de bloque (`-\tx` antes se perdía entero).
- **El `\n` impar entre bloques (`groupBlocks`).** El split por `\n\n` deja el `\n` impar al
  principio del bloque siguiente (`\nnext`). Si lo que sigue es un **párrafo**, se queda ahí como
  break inicial (`<p><br>y`, como siempre: ver ambigüedades). Si es cualquier otro bloque (heading,
  lista, fence, tabla, cita, HR, tablero), que no puede empezar por un break, es el **break final del
  bloque de encima** (`attachTrailingBreak`): párrafo (también el vacío, que pasa a `<p><br></p>`) o
  último ítem de lista; si encima hay un bloque que no admite breaks (heading, HR, código, tabla,
  cita, tablero) o es el inicio del texto, se descarta. Así `x<br>` + `# T`, `x<br>` + lista/fence/
  tablero vuelven exactos; antes `\n# T` daba `<p><br></p><h1>T</h1><p></p>` y el hueco crecía, `\n---`
  quedaba como texto, y un fence/tablero tras un break dejaba un `<p></p>`. Para que funcione,
  `ensureBlockStart` (pre-pasadas de fences y tableros) ya no fuerza paridad par: solo separa líneas
  pegadas.
- **Contenido de un ítem de lista: `paragraph+ list*` (decisión, `LIST_ITEM_CONTENT` en
  `editorExtensions.ts`, para `listItem` y `taskItem`).** Es lo que una lista markdown sabe escribir:
  su texto (uno o más párrafos; los extra se guardan como breaks del primero) y luego sublistas. Con
  el `paragraph block*` de TipTap había **pérdida de datos real**: Backspace al inicio de un ítem lo
  une al de encima como segundo párrafo, y escribir ahí `> `, ```` ``` ````, `# ` o `---` lo
  convertía en cita/código/heading/HR **dentro del ítem**, que `listElToMd` descarta → el texto
  desaparecía al guardar; igual al pegar HTML con un `<pre>` dentro de un `<li>`. Y Backspace al
  inicio del ítem que sigue a uno **con subítems** dejaba su texto **detrás** de la sublista, que al
  reabrir volvía **encima** (reordenado). Con la restricción: las input rules de bloque no saltan en
  la 2ª línea del ítem (el texto queda literal), ProseMirror coloca fuera de la lista (partiéndola)
  los bloques pegados o insertados, y ese Backspace anida el ítem bajo el anterior tras sus
  subítems. Backspace en un ítem sin subítems sigue uniéndolo como segunda línea. No afecta a la
  carga: el parser nunca produce otra cosa en un ítem. Tests de edición con un `Editor` real en
  `editorRoundTrip.test.ts`.
- **Headings: una sola línea.** Un heading markdown no admite saltos: `headingElToMd` escribe cada
  hard break de un heading como **un espacio** (sin los de los bordes, colapsando rachas; solo si hay
  breaks, el resto sale byte a byte). Antes Shift+Enter al inicio de `### ==Título==` guardaba
  `### \n==Título==` y al reabrir el heading se destruía en un párrafo con `###` literal. Un heading
  **vacío** (Enter al principio de uno) se guarda como párrafo vacío en vez de `### ` (que volvía como
  el texto "###"). En el editor, `LineBreak` (`editorExtensions.ts`, `HardBreak` extendido) hace que
  Shift+Enter / Mod+Enter dentro de un heading lo **parta** como Enter en vez de insertar el salto.
- **Celdas de tabla con varios bloques:** la celda es `block+` (Enter en una celda crea otro
  párrafo; se puede pegar una lista o código), pero una fila markdown es una línea. `tableElToMd`
  escribe los bloques de la celda **uno por línea** (`<br>` en la celda: `cellLines`); antes los
  pegaba sin separador (`a` + `b` → `ab`, corrupción de texto). Listas y código conservan el texto,
  no la estructura; una celda con contenido inline directo (HTML de imports) se escribe como antes.
- **Harness de round-trip (`tests/lib/editorRoundTrip.test.ts`, entorno happy-dom).** Prueba el ciclo
  real de la app con el **esquema real** (`getSchema(schemaExtensions())`; `getSchema` no instancia
  NodeViews, así que importar los módulos React no molesta): cargar =
  `createDocument(htmlFromMarkdown(md), schema)` (lo que hace `Editor.tsx`), guardar =
  `htmlToMarkdown(getHTMLFromFragment(doc.content, schema))` (`helpers/editorPipeline.ts`).
  Invariantes: **(a) sin pérdida** — todo documento que el editor puede tener vuelve igual
  (`load(save(D))` igual a `D` y el markdown es punto fijo): fuzz de documentos generados con PRNG
  con semilla (`helpers/docFuzz.ts`: marcas, breaks al inicio/medio/final y rachas de 1-3, párrafos
  vacíos, headings, HR, código, citas, tablas —con columnas con y sin ancho—, tableros, las tres listas anidadas hasta 3 niveles y
  mezcladas, atributos de tarea), más barridos exhaustivos de **todo par de tipos de bloque** en ambos
  órdenes con 0-2 breaks y de **listas anidadas de todo par de tipos** con 0-3 breaks; **(b) estable**
  — markdown arbitrario (líneas de toda sintaxis, también malformada, pegadas o separadas) llega a un
  punto fijo como mucho en el segundo guardado (nada crece) **sin perder texto** (`lostText`: las
  letras/dígitos del original, sin marcadores de lista, numeración, checkbox ni `>`, siguen todas;
  un punto fijo vacío no basta), y si no es ambiguo, en el primero y sin cambiar el documento; **(c)** secciones canónicas (`helpers/roundTripFixtures.ts`, incl. un trozo
  real de nota de trabajo) **byte a byte**. Más: tests de comandos de edición con un `Editor` de
  `@tiptap/core` real. Cómo ampliarlo: un bloque/marca nuevo → añadirlo al generador (`genBlock`/
  `inline`) y, si el formato no puede distinguirlo de otro documento, a `ambiguity()` **con comentario
  de por qué y en qué vuelve** (nunca relajar una aserción); un bug de "línea que vuelve" de una nota
  real → añadir la sección como fixture. `FUZZ_SEEDS=50000 npx vitest run
  tests/lib/editorRoundTrip.test.ts` para fuzz profundo en local (por defecto 4000 + 2000). Ojo:
  happy-dom mantiene vivos los documentos parseados hasta que corren sus tareas pendientes; los bucles
  largos hacen `await breathe()` cada 25 casos o el worker se queda sin memoria. El resto de la
  batería sigue en entorno node (`miniDom` para los tests que solo necesitan `htmlToMarkdown`).
- **Ambigüedades del formato (inherentes; no se arreglan sin cambiar el formato en disco, que
  comparten CLI y app móvil).** Documentos que se escriben igual que otro distinto; `ambiguity()` del
  harness los nombra uno a uno (mantener esta lista en sync):
  - **Dos listas del mismo tipo seguidas** (también anidadas) = una lista cuyo ítem acaba en break →
    vuelven como una lista.
  - **Línea en blanco dentro de un párrafo o ítem** (2+ breaks seguidos con texto detrás) = dos
    párrafos (en un ítem: la lista + un párrafo).
  - **Breaks finales antes de otro bloque:** 2+ = un párrafo vacío; 1 antes de un **párrafo** =
    break inicial de ese párrafo (`x<br>` + `y` ≡ `x` + `<br>y`, vuelve lo segundo). 2+ breaks
    iniciales en un párrafo que no es el primero = párrafo vacío. Igual al final de una cita.
  - **Ítem de nivel superior que acaba en 3+ breaks antes de su hermano** = lista + párrafo vacío +
    lista (en anidadas no hay límite: la indentación lo distingue).
  - **Viñeta vacía o que empieza por break, justo debajo de otra viñeta de su lista:** `- ` ahí se lee
    como línea en blanco (legado de la era YAML) → pasa a break del ítem de encima, y el texto que
    seguía se une a ese ítem (el texto no se pierde). Como primer ítem de su lista round-trippea.
  - **Hard break en un heading:** `# a\nb` es heading + párrafo para cualquier lector markdown (y en
    la salida del LLM), así que se escribe como espacio → vuelve el heading con su texto, sin el salto.
  - **Varios párrafos en un ítem o en una celda** → uno con breaks (el texto no cambia).
  - **Bordes del documento:** `htmlToMarkdown` hace `.trim()`: párrafos vacíos/breaks/espacios al
    inicio o al final se pierden; un ítem numerado o viñeta vacío como última línea pierde el espacio
    (`1.`, `-`) y vuelve como texto.
  - **Texto que parece sintaxis de bloque** en una línea de continuación (`# x`, `- x`, `1. x`,
    `> x`, ```` ``` ````, fila separadora bajo una línea con `|`, `<!--`, `---`): no hay escapes de
    bloque (los de barra invertida son solo inline, ver "Escapes con barra invertida"); se
    relee como ese bloque en cuanto deja de ir pegado a texto (p. ej. tras partirse un párrafo por una
    ambigüedad de arriba). También un marcador `<!-- kanban -->` de un tablero inválido que quedó como
    texto, aunque sea la primera línea: al guardar se normaliza lo de debajo (indentación de listas,
    líneas en blanco) y puede pasar a ser un tablero válido. Es lo que hace que markdown ambiguo
    necesite **dos** guardados para el punto fijo.
  - **Tabla con anchos cuyo separador quedaría alineado con la cabecera** (puerta 2 del ancho, ver
    `note-format.md`): el escritor suma un guion a la última columna con ancho (resta en 80) → vuelve
    0,5em más ancha (más estrecha en 80), estable desde ahí.
  - Otras, ya documentadas arriba: fences anidados, `++`/`==` que ya eran sintaxis al abrir la nota,
    líneas en blanco al final de un bloque de código, espacios finales del código.
- Estos elementos son **markdown plano** en el cuerpo del `.md`: no tocan el frontmatter ni los tres
  espejos del formato (`noteUtils`/`noteFormat`/`cli`), así que sincronizan y se degradan limpio en
  editores externos/CLI.
- **⚠ Pendiente portar a móvil.** `noteflow-mobile/src/editor-web/converters.ts` es una copia línea
  a línea de `markdownHtml.ts` (su cabecera: los cambios se portan desde desktop como diff, y cualquier
  diferencia **reescribe las notas en silencio al guardar** desde el móvil). Los arreglos del
  round-trip de 2026-10 (lista-fantasma y siguientes) **no están portados**; hasta portarlos, el móvil
  puede reintroducir las líneas fantasma / mover texto en notas que el desktop ya escribe bien. Qué
  portar (sin tocar aquí el repo móvil):
  - `groupBlocks`/`continueList`/`listTail` y el agrupado por tipo de `renderMdListItems`.
  - `\n` impar: `attachTrailingBreak`, `ensureBlockStart` sin paridad y `codeBlockLines`.
  - Citas recursivas (`mdBlockquoteToHtml` + `quoteDepth`: sin tableros dentro) y el serializador de
    citas que quita solo el último separador.
  - Tablas: líneas pegadas bajo la tabla como bloque propio (`mdTableToHtml`) y `cellLines`/
    `isBlockCell` al serializar celdas; tablas de una columna (`isTableStart` +
    `TABLE_SEPARATOR_1COL_RE`, ver "Editor: tablas"): sin portar, el móvil las lee como un párrafo
    de texto.
  - **Ancho de columna** (`note-format.md` "Tablas: ancho de columna", desktop 2026-11): el móvil lee como
    tabla un separador con cualquier nº de guiones pero **ignora el ancho** y, al guardar una edición,
    **reescribe todos los separadores con `---`** (borra los anchos puestos en el escritorio). Portar
    `separatorWidths`/`separatorLine`/`pipeOffsets` (las dos puertas y el +1 guion), `data-nf-colw` en
    `mdTableToHtml` y su lectura en `tableElToMd`, el atributo `colwidth` con semántica de guiones en el
    esquema del editor web (y `NoteTable` si usa la tabla de TipTap), y el CSS de `[data-nf-colw]`; sin
    UI de redimensionado no hace falta la franja, pero sí conservar el ancho al guardar.
  - **Escapes con barra invertida** (2026-11-22, ver arriba): lectura (`INLINE_ESCAPABLE`,
    `inlineLiteralSpans` en `inlineToHtml`) y escritura (`writeInline`/`writeLine` + `readInline`). Sin
    portar: el móvil **muestra** `a\*b` con la barra y la conserva al guardar; lo que se teclee en el
    móvil (`a*b c*d`) sigue guardándose sin escapar y vuelve en cursiva; lo que el escritorio dobla
    (`C:\\_x`) el móvil lo muestra con las dos barras; y **sí hay pérdida**: una `\` tecleada en el
    móvil ante un carácter escapable (`C:\_x`, `\[`) se guarda sin doblar, el escritorio la lee como
    escape (muestra `C:_x`) y, si se edita esa sección en el escritorio, la barra se pierde en disco.
  - Headings pegados (`mdParagraphBlockToHtml`), `headingElToMd` (breaks → espacio; heading vacío →
    párrafo vacío).
  - Tareas: `- [x](url)` no es tarea, `- [ ]foo` es viñeta; marcador vacío `emptyMarkerIsItem` y
    tabulador tras el marcador (`parseListLine`), `lead` de `parseMdListItems`.
  - Bloques de código: líneas en blanco finales descartadas al leer.
  - Esquema del editor web móvil: `listItem`/`taskItem` con contenido `paragraph+ list*` y
    Shift+Enter en heading = partir (si su editor lo permite).
