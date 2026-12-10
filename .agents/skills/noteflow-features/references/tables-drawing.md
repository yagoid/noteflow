# Tablas y dibujo en el editor

## Tablas
- **Botón de tabla de la toolbar:** fuera de una tabla (tooltip *Insert table*) abre el **selector de
  tamaño**; con el cursor o una selección **dentro de una tabla** (tooltip *Table options*, botón
  resaltado) abre el **menú de la tabla** sobre la celda activa, bajo el botón (el mismo del clic
  derecho, con *Delete table*). Pulsarlo otra vez cierra lo abierto. Selector de tamaño: rejilla 8×8 donde el ratón resalta
  filas × columnas y el clic inserta; con teclado, flechas mueven la selección, `Enter` inserta y `Esc`
  cierra devolviendo el foco al editor. La etiqueta muestra `filas × columnas` (p. ej. `3 × 4`) y las
  **filas incluyen la de cabecera** (3 × 4 = cabecera + 2 filas, 4 columnas). Arranca en 3 × 3. Se
  puede elegir **una sola columna** (1 × 1 incluido); una tabla que se queda en una columna al borrar
  columnas sigue siendo tabla al reabrir la nota.
- **`/table`** (o `/tabla`, `/grid`, en cualquier idioma) inserta una tabla 3×3 con cabecera. También
  en notas vinculadas (una pipe-table es markdown estándar). **No se ofrece** dentro de una lista ni
  dentro de otra tabla (markdown no puede guardar ahí una tabla).
- **Dónde cae la tabla nueva:** en el cursor (sustituye un párrafo vacío o parte el párrafo). Si el
  cursor está en una **lista** o en una **tabla**, el botón la inserta **justo después** de la lista /
  tabla más externa (nunca anidada); dentro de una cita se queda en la cita. Con un tablero kanban
  seleccionado, va detrás del tablero en vez de sustituirlo.
- Siempre con **fila de cabecera**. Borrar una tabla: clic derecho o botón de tabla de la toolbar →
  *Delete table*.
- **Asas en el borde** (prototipo aprobado 2026-11): al pasar el ratón por una celda aparece una pestaña
  fina sobre el **borde superior de su columna** y otra en el **borde izquierdo de su fila** (cabecera
  incluida); crecen y muestran un grip al acercarse. **Clic** = selecciona la columna/fila entera y abre
  su menú (el asa queda en color de acento; otro clic lo cierra). **Arrastrar** el asa reordena: una
  línea de acento marca el hueco de destino, la línea arrastrada se atenúa y una etiqueta sigue al
  puntero; al soltar, la línea queda seleccionada en su sitio nuevo. `Esc` cancela; soltar donde estaba
  no hace nada. La fila de cabecera lleva un **candado**: no se arrastra, y si arrastras una fila sobre
  ella la cabecera se raya en rojo y la etiqueta avisa *The header is fixed*.
- **Menú de columna:** *Insert left / right*, *Duplicate column*, *Move left / right*, *Align column*
  (izquierda/centro/derecha; persiste vía `:---:` y el menú sigue abierto), *Reset width* (deshabilitada
  si la columna ya se ajusta a su contenido; no aparece en notas vinculadas), *Sort A → Z / Z → A*
  (*1 → 9 / 9 → 1* si la columna es numérica), *Clear column* (vacía los datos, **no** el nombre de la
  cabecera) y *Delete column* (en rojo). **Menú de fila:** *Insert above / below*, *Duplicate row*,
  *Move up / down*, *Clear row* y *Delete row*; en la cabecera, *Clear header* y una nota explicando que
  es fija. Lo imposible sale **deshabilitado, no oculto**, con el motivo al pasar el ratón (mover la
  cabecera, insertar encima de ella, borrar la única columna, ordenar con menos de dos filas…).
  Teclado: ↑/↓ recorren las opciones, `Enter` ejecuta, `Esc` cierra. Cada acción = un solo `Ctrl+Z`.
- **Barras «+»:** al acercar el ratón al borde derecho (o inferior) de la tabla aparece una barra fina
  con «+» que **añade una columna (o fila) al final** y pone el cursor en su primera celda. Solo ocupan
  hueco de la propia tabla (su margen inferior, el margen derecho del editor): nunca tapan el párrafo
  siguiente ni las celdas, así un clic ahí siempre pone el cursor. Por eso, en el editor, debajo de cada
  tabla queda algo más de aire que en las vistas de solo lectura. Si no hay sitio (p. ej. una tabla ancha
  en una sticky estrecha) la barra se adelgaza o no aparece; añadir sigue en los menús.
- **Resumen de la selección:** con **2 o más celdas** seleccionadas (un rango, una fila o una columna
  entera) aparece bajo la tabla una pastilla con la **suma**, y si hay 2+ números también la **media**,
  el **mínimo** y el **máximo**, seguidos de "N números · M celdas"; sin números, "M celdas · K con
  texto". Los números salen con el formato del idioma de la app (`1,234.5` / `1234,5`): la suma con los
  decimales del número que más tenga (2,50 + 1 = 3,50), el mínimo y el máximo tal como está escrita su
  celda (con 4 y 2,25: «Máx 4», no «4,00») y la media con hasta 2. La **cabecera
  nunca se suma**: al seleccionar una columna entera solo cuentan sus datos; seleccionar solo celdas de
  la cabecera las cuenta como celdas. Es solo informativa (no se pulsa ni se copia); comparte el hueco
  bajo la tabla con la barra «+», que se acorta a su derecha.
- **Clic derecho** en una celda (ahí, con Cortar/Copiar/Pegar arriba; y el botón de tabla de la toolbar dentro de una tabla): menú **corto**
  — *Row*: insertar encima/debajo y eliminar; *Column*: insertar a la izquierda/derecha y eliminar;
  *Clear N cells* si hay varias celdas seleccionadas; y *Delete table*. Duplicar, alinear y ordenar están
  en los menús de las asas. Clic derecho dentro de la selección de celdas la conserva; fuera, mueve el
  cursor a la celda pulsada.
- Asas, «+», cambiar el ancho y clic derecho funcionan también en las **notas sticky** (que no tienen
  toolbar); en las **notas vinculadas** editables todo salvo el ancho de columna; nada en solo lectura.
  Ya no hay hilera de mini-botones de tabla bajo la toolbar.
- **Cabecera obligatoria:** no se puede borrar la fila de cabecera ni insertar una fila
  por encima de ella (las pipe-tables de markdown exigen cabecera). Las celdas de cabecera
  vacías se quedan vacías (sin texto guía).
- **Aspecto (prototipo aprobado 2026-11, cabecera "Etiqueta"):** la cabecera es una **etiqueta
  pequeña en mayúsculas, gris (texto atenuado) y con tracking**, sin fondo ni color de acento; filas
  sin cebreado, solo la rejilla fina del borde del tema. Con el editor enfocado, la **celda del
  cursor** lleva un contorno fino del color de acento; una **selección de celdas** (arrastrar entre
  celdas o `Shift`+clic) se tiñe de acento con **un único contorno** alrededor del rango, sin la
  selección de texto nativa encima. Igual en todos los temas (solo variables del tema).
- **Columnas ajustadas al contenido por defecto:** cada columna toma el ancho de su contenido, con un
  mínimo (una celda vacía sigue siendo cómoda de clicar) y un máximo (el texto largo salta de línea
  dentro de la celda). Una tabla estrecha no ocupa todo el ancho; una que no cabe **conserva el ancho
  natural de sus columnas** (no las estrecha: las etiquetas cortas no se parten en dos líneas) y hace
  **scroll horizontal** propio, sin desbordar la nota. Igual en el chat de IA, las vistas previas y los
  stickies; en las tarjetas del resumen de nota (no hacen scroll) las columnas automáticas sí se
  estrechan hasta el mínimo y lo que no cabe se recorta.
- **Cambiar el ancho de una columna:** al acercar el ratón al **borde derecho** de una columna aparece
  una línea de acento y el cursor de redimensionar; **arrastrar** cambia el ancho en vivo (a saltos de
  medio carácter, desde el ancho mínimo de una columna automática —y nunca más estrecha que la palabra más
  larga de su cabecera, que no se parte— hasta unos 80 caracteres) y al soltar queda guardado — un solo
  `Ctrl+Z` lo deshace;
  `Esc` cancela el arrastre. **Doble clic** en el borde, o *Reset width* en el menú de la columna, la
  devuelve a ajustarse al contenido. Una columna con ancho lo mantiene aunque cambie el texto (una
  palabra muy larga de una celda se parte en vez de ensancharla; si luego la cabecera recibe una palabra
  más larga, la columna se ensancha lo justo para no partirla), viaja con ella al moverla o duplicarla y se ve igual
  en las vistas previas, el resumen y los stickies, porque escala con el tamaño de letra. Se guarda en el
  propio markdown, en el nº de guiones de la fila separadora (`| ------------ | --- |`): cualquier editor
  sigue viendo una tabla normal. Las tablas que vienen de fuera (pegadas como texto, las del chat de IA,
  las formateadas por otra herramienta) entran con columnas automáticas. En las **notas vinculadas** no
  se ofrece (es un fichero Markdown externo: sus separadores se quedan en `---`). La app móvil aún no lo
  conserva.
- **Enter en una celda** crea otra línea en la celda; se guarda como salto de línea (`<br>`) y al
  reabrir es una línea más del mismo párrafo (antes las dos líneas se guardaban pegadas: `ab`).
- **Atajos de teclado** (con el cursor o una selección de celdas en una tabla; `Mod` = Ctrl, ⌘ en
  macOS): `Alt+↑/↓` mueve la fila (solo filas de cuerpo: la cabecera no se mueve ni nada sube por
  encima de ella); `Alt+←/→` mueve la columna con su cabecera y su alineación (`⌘⌥←/→` en macOS, donde
  `⌥←/→` salta palabras); `Mod+Enter` inserta una fila debajo (en la cabecera, justo debajo de ella);
  `Mod+Shift+Enter` una columna a la derecha; `Mod+D` duplica la fila (la cabecera no); `Mod+Shift+⌫`
  elimina la(s) fila(s) y `Alt+Shift+⌫` la(s) columna(s). El cursor va a la fila/columna nueva o a la
  copia; cada atajo se deshace con un solo `Ctrl+Z`. En los bordes (primera fila hacia arriba, última
  columna a la derecha…) no hacen nada. Fuera de una tabla las teclas siguen como siempre (`Mod+Enter`
  = salto de línea, `Alt+↑/↓` = mover ítem de lista); dentro de una lista en una celda, `Alt+↑/↓`
  mueve el ítem, no la fila. `Tab`/`Shift+Tab` = celda siguiente/anterior (`Tab` en la última celda
  añade una fila); `Enter` = otra línea en la celda. Listados en Ajustes → Atajos → *Tables* y, a la
  derecha de cada opción, en los menús de las asas y del clic derecho / toolbar. Con un menú de tabla
  abierto los atajos siguen funcionando (actúan sobre la línea que el menú seleccionó) y, si cambian la
  tabla, el menú se cierra.
- **Retroceso/Supr con celdas seleccionadas** las **vacía** (nunca borra filas ni la tabla, aunque
  estén todas seleccionadas). Borrar la tabla: botón de tabla de la toolbar o clic derecho →
  *Delete table*.
- **Copiar/cortar celdas** (selección de celdas): se copian como **texto separado por tabuladores**
  (una celda sola, su texto tal cual), que cae en celdas al pegar en Excel/Sheets (también con "pegar
  solo valores"), y como tabla para pegar dentro de NoteFlow (conserva negritas, enlaces…). Cortar
  vacía las celdas, sin borrar filas.
- **Pegar desde una hoja de cálculo** (Excel, Google Sheets, Numbers, LibreOffice) o texto con
  tabuladores: fuera de una tabla crea una **tabla nueva** con la primera fila como cabecera (el texto
  de las celdas tal cual, sin interpretar `*` ni `|`); dentro de una tabla **rellena las celdas** desde
  la celda del cursor, ampliando filas/columnas si hace falta (o rellena la selección de celdas). No se
  pega además la imagen del rango que añade Excel. Prosa con algún tabulador, listas de Word, código
  indentado, CSV o una tabla markdown no se convierten en tabla por esto. Si la celda de la hoja
  lleva un enlace o texto con formato parcial, se pega como tabla HTML (siguiente punto) para no
  perderlo; la negrita de celda entera de Excel/Sheets no se conserva.
- **Pegar una tabla HTML** (web, Word, Google Docs…): si tiene enlaces, negritas, cursivas… se
  conservan (dentro o fuera de otra tabla); una tabla sin formato entra igual que desde una hoja de
  cálculo. En ambos casos se ajusta a lo que markdown puede guardar — la primera
  fila pasa a ser la cabecera, las celdas combinadas se separan (el contenido queda en la primera), las
  tablas anidadas pasan a texto, el título (`<caption>`) se descarta y la alineación es una por
  columna. Dentro de otra tabla, sus celdas entran en las celdas (nunca una tabla dentro de otra).
- **Pegar markdown con tabla:** en modo markdown, pegar texto que contenga una
  tabla markdown (`| a | b |` + fila separadora `|---|---|`) la convierte en tabla real
  (antes se pegaba como texto literal). El modo texto muestra siempre el fuente tal
  cual — para verla renderizada hay que cambiar a modo markdown.

## Dibujo dentro de la nota (Excalidraw)
- En el editor en **modo markdown**, el botón **Insertar dibujo** de la toolbar (tras el del kanban) o `/draw` (también `/drawing`, `/canvas`, `/dibujo`, `/lienzo`,
  `/excalidraw`, en cualquier idioma) inserta un dibujo y abre el **lienzo** a pantalla completa
  (Excalidraw: formas, flechas, texto, lápiz e imágenes; sin librería online, sin incrustar webs ni
  IA). **Hecho** (o `Ctrl+Shift+Enter`) guarda y cierra; **Cancelar** cierra y, si hubo cambios, pregunta
  antes de descartarlos. `Esc` es del lienzo (deseleccionar, salir de una herramienta), no lo cierra. Un
  dibujo nuevo que se cierra vacío desaparece de la nota.
- En la nota el dibujo se ve como una **tarjeta con su vista previa** (se genera al mostrarse, no se
  guarda una copia de la vista previa). Para editarlo: **doble clic**, el botón **Editar** de la tarjeta (aparece al
  pasar el ratón o con el bloque seleccionado) o `Ctrl+Enter` con el bloque seleccionado (`Enter`
  con el bloque seleccionado no lo edita: crea una línea nueva debajo). Un clic lo
  **selecciona** (borde de acento): `Backspace`/`Supr` lo borran y `Ctrl+Z` lo devuelve. Escribir o pegar
  con el dibujo seleccionado **no lo sustituye**: el texto va a un párrafo nuevo debajo. Si el dibujo es lo
  último (o lo primero) de la sección, `↓` / `↑` con él seleccionado o `Ctrl+End` / `Ctrl+Home` dejan el
  cursor al otro lado. El asa del borde inferior cambia el **alto** de la vista previa
  y las de los lados el **ancho**: más ancha que la columna de lectura, la tarjeta sobresale centrada por
  los dos márgenes (como las imágenes) hasta el ancho del editor, y el dibujo se ve más grande; doble clic
  en un asa lateral vuelve al ancho del texto. Cada cambio de tamaño es un solo paso de `Ctrl+Z`.
- Abrir el lienzo y cerrarlo sin cambiar nada **no modifica la nota** (ni un byte).
- **Diagramas Mermaid:** un bloque escrito como texto Mermaid (lo que escriben la IA o el CLI, o tú en
  modo texto) se ve dibujado. Se puede abrir en el lienzo: mientras no cambies nada sigue siendo Mermaid;
  si lo cambias y pulsas Hecho pasa a ser un dibujo y deja de poder editarse como texto (el lienzo lo
  avisa). Los tipos que Mermaid solo sabe dibujar como una imagen (gantt, pie, mindmap, journey,
  gitGraph, timeline) se muestran pero **no se pueden editar como dibujo**: se cambia su texto en modo
  texto. Si el Mermaid no es válido, la tarjeta muestra el código y el error; el bloque no se toca y
  **Edit** sale atenuado y no hace nada (su tooltip explica que hay que corregir el texto en Modo texto;
  doble clic y `Ctrl+Enter` tampoco abren el lienzo). Al pasar a Excalidraw, una etiqueta cuya palabra
  más larga no cabe en su forma baja algo de letra y, si hace falta, la forma se ensancha: las palabras
  no se parten. Con tema oscuro, los tipos que son una imagen (pie, gantt…) se dibujan con el tema
  oscuro de Mermaid en vez de invertir sus colores.
- En **modo texto** se ve tal cual es en disco: dos marcadores `<!-- drawing -->` / `<!-- /drawing -->`
  alrededor de un bloque de código `mermaid` (el texto) o `excalidraw` (la escena, un elemento por
  línea). Si ese texto se rompe (p. ej. un conflicto de sync dentro), deja de ser un dibujo y se ve como
  texto y código normales, con todo su contenido; al arreglarlo vuelve a ser un dibujo.
- **Dónde se puede editar:** ventana principal, ventana de sección y la columna 3 de la vista de
  contenido (es el mismo editor). En las **sticky** y en las vistas de
  solo lectura (vista de nota, tarjeta de vista previa, historial de versiones, chat)
  el dibujo se muestra como su **texto** (etiquetas y conexiones «A → B», o el Mermaid), sin imagen. En
  notas vinculadas (Markdown plano) el bloque es texto y código, como cualquier otra sintaxis propia.
- **Búsqueda:** un dibujo se busca por lo que dice (sus etiquetas y conexiones, o el texto Mermaid), en la
  búsqueda de la nota (`Ctrl+F`: el bloque entero se resalta como coincidencia) y en la global (sidebar,
  paleta, vista de contenido). Nunca por sus datos internos: buscar un color o un identificador no lo
  encuentra. En `Ctrl+F` cada etiqueta cuenta una vez (no otra vez en la conexión «A → B» que la
  repite; buscar una conexión, «A → B» o «→», sigue encontrando el bloque). El recuento de palabras
  cuenta sus etiquetas, y nada de un dibujo crea `#tags` ni alarmas.
- **IA:** el asistente ve un dibujo hecho a mano como una línea `[drawing #1: etiquetas ; A → B]` (no puede
  modificarlo ni borrarlo: si reescribe la sección y se lo deja fuera, el dibujo se conserva al final de
  la sección) y un
  diagrama Mermaid como su texto, que sí puede cambiar. Puede **crear** diagramas: escribe un bloque
  Mermaid y la app lo dibuja.
- **Si la nota cambia mientras dibujas** (una sincronización, la IA, otra ventana, o cambias de nota desde
  la bandeja): al pulsar Hecho el dibujo se guarda en su nota igualmente; si justo ese dibujo fue
  modificado o borrado entretanto, la app avisa y ofrece insertar tu versión como un dibujo nuevo. Al
  cerrar la ventana con el lienzo abierto la app intenta guardar lo dibujado (mejor esfuerzo, como el
  resto de cambios pendientes: en una nota cifrada puede no llegar a escribirse). Si el guardado falla,
  avisa y ofrece reintentar o copiar el dibujo.
- **Pegar imágenes:** copia una captura u otra imagen, lleva el puntero al lienzo y pulsa `Ctrl+V`
  (`⌘V` en macOS). Puedes moverla y cambiar su tamaño. **Hecho** guarda la imagen dentro del dibujo
  y aparece también en la vista previa. La app móvil muestra el dibujo en modo de solo lectura y el CLI
  muestra su texto. La exportación a PNG/SVG sigue pendiente.
