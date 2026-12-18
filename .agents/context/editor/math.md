# Editor: fórmulas LaTeX

- [Dónde vive](#dónde-vive)
- [Qué dólar abre una fórmula](#qué-dólar-abre-una-fórmula)
- [Escape contextual del dólar](#escape-contextual-del-dólar)
- [Escritura de una fórmula inline](#escritura-de-una-fórmula-inline)
- [Bloque de fórmula](#bloque-de-fórmula)
- [Fórmula en varias líneas dentro de un ítem](#fórmula-en-varias-líneas-dentro-de-un-ítem)
- [Nodos y HTML](#nodos-y-html)
- [Pintado](#pintado)
- [Escribir y editar](#escribir-y-editar)
- [La fórmula abierta cuando la nota cambia](#la-fórmula-abierta-cuando-la-nota-cambia)
- [Pegar y copiar](#pegar-y-copiar)

El TeX se guarda tal cual: una nota que ya tiene `$…$` no cambia por abrirla y guardarla, y un texto con
dólares (precios, shell, PowerShell, PHP, rutas) ni cambia de aspecto ni pierde una barra. Es sintaxis de
Obsidian y GitHub, no de NoteFlow, así que vale igual en Markdown plano (notas vinculadas).
Decisión: `.agents/decisions/editor-math-dollar-rules.md`.

## Dónde vive

`src/lib/mathMarkdown.ts` es una hoja sin imports: lectura (`readMathSpan` inline, `matchMathBlock`
bloque), escritura (`writeMathSpan`, `writeMathBlock`) y HTML. El escritor comprueba con las mismas
funciones de lectura que lo escrito se relee; una regla nueva va en ellas y en ningún otro sitio. Se copia a
la web (`docs/scripts/notes-sync.mjs`), que no lleva KaTeX y enseña la fuente, y es parte del espejo móvil.

Tests: reglas y casos en `tests/lib/mathMarkdown.test.ts`; fórmulas dentro del fuzz de
`tests/lib/editorRoundTrip.test.ts` y `tests/lib/markdownEscapes.test.ts`; pintado en
`tests/lib/mathRender.test.ts`; teclado, campo y pegado en `tests/lib/mathEditing.test.ts`, que monta las
extensiones de `Editor.tsx` porque importa cuál ve antes cada tecla; el campo con el sync real en
`tests/components/editorExternalContent.test.ts`; fixtures `MATH_SECTION` y
`DOLLARS_SECTION`. Un texto con dólares que se lea mal se añade a la segunda. happy-dom retiene cada
documento con un elemento de guion sin definir: `tests/helpers/editorPipeline.ts` define `nf-math` para que
el fuzz no agote la memoria.

## Qué dólar abre una fórmula

`inlineLiteralSpans` lee fórmulas, code spans y escapes en el mismo barrido: gana lo que empieza antes, y
dentro no hay marcas, enlaces ni escapes. Busca el cierre desde cada dólar: `DeadEnds` recuerda que ya no
hay ninguno más adelante, o una línea larga de código minificado costaría segundos en cada guardado.

- `$…$`: las condiciones de vecindad están en `readMathSpan`. Cierra en el primer `$` sin escapar; si ese
  no cumple, no hay fórmula (no se busca otro). Las letras que bloquean son solo las latinas, porque en
  chino o japonés se escribe pegado (`设$x$为实数`).
- Tras el cierre tampoco puede ir `{` ni `(`: `${a}/${b}`, `$(a)$(b)` y `$HOME/$(whoami)` son shell. Coste:
  `$f$(x)` escrito fuera es texto; el editor lo escribe con `` $`f`$(x) ``.
- `` $`…`$ ``: sin condiciones de vecindad ni de enlaces, porque es a lo que siempre puede recurrir el
  escritor. Cierra en el primer backtick sin escapar, y solo si le sigue `$` (`` $`ls` y `$HOME` `` es
  texto). Un `$` seguido de backtick solo abre esta forma.
- `$$…$$` en una línea: sin condiciones alrededor, con contenido que no empiece por `$` ni esté en blanco.
- **Code spans:** si el cierre de `$…$` o `$$…$$` cae dentro de un code span, no hay fórmula
  (`` $HOME o `$` ``, `` echo $$ y `$$` ``), aunque el dólar empiece antes.
- **Enlaces e imágenes:** si un dólar cae en el texto o la URL de un enlace y el otro fuera, no hay fórmula
  (`[$5](https://a.b) o 10$`): el enlace manda. `crossesLink` solo mira lo que el escape no cambia; con
  otra cosa, lector y escritor dejarían de coincidir.
- Siguen siendo ambiguos, y se leen como fórmula sin que cambie el fichero: `$5–10$`, una regex con dos
  `$` fuera de código, `pid $$ y $$`.

## Escape contextual del dólar

`$` no está en `INLINE_ESCAPABLE`: `\$` solo es escape si ese dólar, sin la barra, abriría una fórmula; si
no, la barra es texto (`C:\$Recycle.Bin`, `$dir\$file`). El carácter anterior se mira saltándose las
barras, al leer y al escribir: por eso `C:\dir\$x$` tampoco es escape.

En `renderLine` los dólares se resuelven de derecha a izquierda: que uno abra depende de todo lo que le
sigue ya escrito. No pueden ir en el bucle de `writeLine`, que nunca retira una barra: al escapar un dólar,
otro que iba delante puede dejar de abrir fórmula, y su barra pasaría a verse como texto.

- El nombre de un enlace a sección se lee como texto plano, así que su `$x$` va sin barra.
- `__$x$__` escrito fuera es texto (bloquea el `_`) y al guardarse como `**` gana una barra, porque tras `*`
  sí abriría. No se distingue porque el escritor solo conoce el carácter anterior, no si cierra negrita.

## Escritura de una fórmula inline

- `$…$` pasa a `` $`…`$ `` cuando lo de al lado no la deja leer (`$x$` + `s`, dos seguidas). Es el único
  cambio de delimitador; el nodo vuelve con ese `delim`.
- El TeX solo se toca si ninguna forma lo admite: un espacio entre dólares pegados o tras una barra final,
  saltos de línea a espacios (con los comentarios `%` juntos al final, o se comerían lo que sigue), `\lq`
  por un backtick suelto (nunca el de `` \` ``, que es el acento grave) y un espacio en `](`.

## Bloque de fórmula

- Empieza en columna 0 por `$$` y acaba en el primer `$$` sin escapar, sin nada detrás. Las líneas en blanco
  solo valen si ambos `$$` están solos en su línea: si no, dos `$$` sueltos de una nota se tragarían lo que
  hay entre ellos.
- Sangrado, solo en esa forma y tras una línea en blanco (así lo ponen los LLM bajo un paso): se guarda en
  columna 0, sin la sangría común de su TeX.
- `isolateMathBlocks` corre la última de las pre-pasadas. Una línea interior que empieza por ```` ``` ```` o
  `<!--` anula la región: no puede contener código, tableros ni dibujos. El escritor sangra un espacio una
  línea de TeX así.
- Pegado a un ítem de lista, aunque esté en columna 0, es del ítem (con líneas en blanco, texto:
  § "Fórmula en varias líneas dentro de un ítem"): así queda en disco la segunda línea de un
  ítem, y aislarlo partiría la lista.
- Una línea `$$x$$` pegada a texto queda inline y no parte el párrafo.
- Quien parta markdown en bloques por líneas en blanco debe saltarse la región con `matchMathBlock`
  (`splitTopBlocks` de `src/lib/linkedMarkdown.ts`, el recorte de `src/lib/noteOverviewGrid.ts`).

## Fórmula en varias líneas dentro de un ítem

Un ítem solo contiene texto y listas, así que `foldListMath` pliega un `$$`…`$$` de varias líneas a un
`$$…$$` en una, sacando antes las anotaciones de la tarea, que van en su primera línea. Queda como texto si
tiene una línea en blanco o un comentario `%`, y, salvo que ambos `$$` estén solos, si una de sus líneas
parece otro ítem (`- $$ es un pid` / `- kill $$`) o nada dice que sea TeX.

Con una línea en blanco, el `$$` de cierre queda fuera de la lista para el separador de bloques.
`listMathEnd` lo salta junto con su TeX: si abriera un bloque, se llevaría la prosa siguiente como TeX. Si el
`$$` del ítem está suelto (un PID) y el siguiente abre un bloque de verdad, gana la lectura que deja menos
`$$` sin pareja.

## Nodos y HTML

- `mathInline` (`tex`, `delim`) y `mathBlock` (`tex` con sus saltos) están en
  `src/components/Editor/MathNodes.ts`. Se pintan como `<nf-math>`: la fórmula son sus atributos `data-*` y
  el texto interior, su fuente.
- `leafText` hace que `textContent` y `textBetween` de ProseMirror incluyan la fuente (índice, prompt de
  agentes). El código que pasa su propio texto de hoja debe contemplarlo, y el que convierte desplazamientos
  de texto en posiciones debe pasar un carácter por átomo. `renderText` ya lo hace: sin `range` lo llaman las
  reglas de escritura de TipTap, que cuentan longitudes, y con la fuente `**negrita $x$**` daba formato a
  otro trozo.
- El TeX de HTML ajeno sale de la anotación `application/x-tex` de KaTeX o MathML; sin ella, el elemento se
  lee como cualquier otro. En un ítem, celda o heading, un bloque pegado pasa a `$$…$$` inline.

## Pintado

- `<nf-math>` es un custom element (`src/lib/mathElement.ts`, registrado en `src/main.tsx`) que se pinta a sí
  mismo desde sus atributos. Por eso todo lo que pinta markdown con `innerHTML` (previews, chat, informes,
  tarjetas) enseña fórmulas sin hacer nada. Sus hijos son solo aspecto: nadie debe leerlos.
- Leer texto de una página con fórmulas (`innerText`, una selección) da las piezas de KaTeX: pasa por
  `withMathSources`. El `copy` de texto de solo lectura ya lo hace; el editor escribe su propio portapapeles.
- **KaTeX y no MathJax:** pinta de forma síncrona (sin parpadeo en cada trozo del chat ni en cada tecla) y ya
  iba en la app con Mermaid. Coste: cubre menos paquetes de LaTeX; la química (`mhchem`) va incluida.
- Solo `src/lib/mathRender.ts` importa `src/lib/mathKatex.ts`, y con `import()`: fuera del arranque.
  `katexWoff2Only` (`vite.config.ts`) deja solo las fuentes woff2 y falla el build si KaTeX cambia su CSS.
- `trust: false`, `maxExpand`, `maxSize` y `MAX_TEX_LENGTH` porque el TeX puede venir de fuera (un LLM, una
  nota importada). `macros` va nueva en cada pintado: KaTeX escribe en ella los `\gdef`.
- Los números automáticos de `align` se ocultan: la misma fórmula sale en la nota y en sus previews. `\tag` sí.

## Escribir y editar

`src/components/Editor/MathEditing.ts` (reglas, teclado, qué fórmula está abierta) y `MathPopover.tsx` (el
campo, uno por editor).

- La regla del `$` actúa al teclearlo, no al carácter siguiente: el autosave guardaría `\$x$` entre medias.
  Si el carácter que llega justo detrás impide el cierre (`$HOME/$USER`), se deshace a texto. Eso lo hace un
  plugin propio por encima de `AutoCloseBrackets`, que se queda con el `(` de `$HOME/$(`; el carácter sigue
  después el camino de cualquier otro.
- Las reglas solo miran el texto hasta el nodo anterior, y no actúan con un backtick abierto delante.
- **No hay borrador:** cada tecla del campo va al documento.
- El campo no se reescribe con sus propios cambios ni cuando solo cambia cómo los escribe la nota
  (`isSameFormula`): lo que el TeX no puede guardar tal cual (un espacio o una `\` al final) movería el cursor.
- Mientras se edita, un TeX a medias deja pintada la última fórmula válida (`data-editing`); el error va en el
  campo.
- Un bloque seleccionado no se reemplaza al teclear (`selectedAtom.ts`); una fórmula inline, sí, como cualquier
  átomo. Por eso el campo inline nunca la deja seleccionada al cerrarse, tampoco con un clic fuera: lo
  siguiente que insertara la barra la borraría.
- Escribir el `$` de apertura delante de un texto que ya tiene el de cierre no crea fórmula.

## La fórmula abierta cuando la nota cambia

El sync reemplaza de una vez todo lo que hay entre el primer y el último cambio, así que la posición mapeada
no dice si la fórmula sigue ahí: puede caer en otra, y las teclas del campo la reescribirían.

- `locateFormula` (`src/components/Editor/locateFormula.ts`) busca primero su línea, con el mismo emparejado
  que el caret, y dentro de ella la fórmula. La línea más parecida solo vale si a la inversa también lleva a la
  original: con `- uno $a$` borrada, `- tres! $a$` no es la suya. En la duda, el campo se cierra.
- Un TeX a medias vuelve del sync escrito de otra forma (`x + \` como `` $`x + \ `$ ``): `followFormula` repone la
  que se está tecleando, o el delimitador de emergencia se quedaría en la nota.
- Si ya no está, el foco pasa al editor, con el caret en el texto más cercano. Nunca en un nodo: el que queda en
  su sitio (otra fórmula, un tablero) lo borraría la tecla siguiente. Sin texto en la nota, el editor no
  recibe el foco.
- Con la fórmula inline **vacía**, el contenido externo se difiere (`emptyFormulaOpen`), como en una
  composición IME: no tiene markdown, ni a veces su ítem, y desaparecería mientras se escribe. Escribir en ella
  o quitarla es una edición, y su guardado fusiona lo que esperaba. Restaurar una versión no espera.

## Pegar y copiar

- Texto plano: si es markdown, lo lee el lector. Si no, y con HTML rico (un chat o una web traen `<strong>`
  y el `$$…$$` como texto), `withPastedFormulas` convierte las fórmulas y deja el resto del pegado como
  estaba. Lee el texto de cada bloque, fuera de código, como la línea de markdown que sería: las marcas no
  la cortan (`<b>US</b>$5 y 6$` es texto), pero solo toma una fórmula que cae entera en un nodo de texto.
  Un párrafo que es solo un bloque `$$` pasa a bloque donde cabe uno (`blockFits` del destino); en un ítem,
  una celda o un heading queda inline.
- `\(…\)` y `\[…\]` (`src/lib/mathDelimiters.ts`) se convierten al pegar y, solo en pantalla, en el chat. No
  se leen en una nota. Son también los grupos de una regex y un corchete escapado, así que exigen una señal
  que una regex no tiene; una pareja sin ella solo cuenta si otra del mismo pegado la tiene, aunque esté
  en otro párrafo del HTML.
- El texto plano de lo copiado es la fuente; el HTML, `<nf-math>` sin pintar.
