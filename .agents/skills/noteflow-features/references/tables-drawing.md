# Tablas y dibujo en el editor

- [Tablas](#tablas)
  - [Asas de fila y columna](#asas-de-fila-y-columna)
  - [Ancho de las columnas](#ancho-de-las-columnas)
  - [Teclado en una tabla](#teclado-en-una-tabla)
  - [Copiar y pegar](#copiar-y-pegar)
- [Dibujo dentro de la nota (Excalidraw)](#dibujo-dentro-de-la-nota-excalidraw)
  - [Diagramas Mermaid](#diagramas-mermaid)
  - [Si la nota cambia mientras dibujas](#si-la-nota-cambia-mientras-dibujas)

Implementación: `.agents/context/editor/tables.md` y `.agents/context/editor/drawing.md`.

## Tablas

### Insertar una tabla

- **Botón de tabla de la toolbar:** fuera de una tabla abre el **selector de tamaño**; con el cursor o
  una selección dentro de una tabla (botón resaltado) abre el **menú de la tabla** sobre la celda
  activa, el mismo del clic derecho. Pulsarlo otra vez cierra lo abierto.
- **Selector de tamaño:** rejilla donde el ratón resalta filas × columnas y el clic inserta; con
  teclado, flechas, `Enter` inserta y `Esc` cierra devolviendo el foco al editor. La etiqueta
  `filas × columnas` **incluye la fila de cabecera** (3 × 4 = cabecera + 2 filas). Se puede elegir una
  sola columna; una tabla que se queda en una columna al borrar columnas sigue siendo tabla al reabrir.
- **`/table`** (o `/tabla`, `/grid`, en cualquier idioma) inserta una tabla 3×3 con cabecera, también
  en notas vinculadas (una pipe-table es markdown estándar). No se ofrece dentro de una lista ni de
  otra tabla: markdown no puede guardar ahí una tabla.
- **Dónde cae:** en el cursor (sustituye un párrafo vacío o parte el párrafo). En una lista o una
  tabla, el botón la inserta justo después de la lista o tabla más externa (nunca anidada); dentro de
  una cita se queda en la cita; con un kanban seleccionado, va detrás del tablero.

### Cabecera obligatoria

Siempre hay fila de cabecera: no se puede borrar ni insertar una fila encima de ella, porque las
pipe-tables de markdown la exigen. Las celdas de cabecera vacías se quedan vacías, sin texto guía.

### Asas de fila y columna

Al pasar el ratón por una celda aparece una pestaña fina en el borde superior de su columna y otra en
el borde izquierdo de su fila (cabecera incluida).

- **Clic** selecciona la fila o columna entera y abre su menú; otro clic lo cierra.
- **Arrastrar** reordena: una línea de acento marca el hueco de destino y, al soltar, la línea queda
  seleccionada en su sitio nuevo. `Esc` cancela; soltar donde estaba no hace nada. La cabecera lleva
  un candado: no se arrastra, y arrastrar una fila sobre ella avisa *The header is fixed*.
- **Menú de columna:** insertar a izquierda/derecha, duplicar, mover, alinear (persiste en `:---:` y
  el menú sigue abierto), *Reset width* (deshabilitada si ya se ajusta al contenido; no aparece en
  notas vinculadas), ordenar A → Z / Z → A (1 → 9 si la columna es numérica), *Clear column* (vacía
  los datos, no el nombre de la cabecera) y *Delete column*.
- **Menú de fila:** insertar encima/debajo, duplicar, mover, vaciar y borrar; en la cabecera, *Clear
  header* y una nota explicando que es fija.
- Lo imposible sale **deshabilitado, no oculto**, con el motivo al pasar el ratón (mover la cabecera,
  borrar la única columna, ordenar con menos de dos filas…). Teclado: ↑/↓, `Enter`, `Esc`. Cada
  acción se deshace con un solo `Ctrl+Z`.

### Barras «+»

Al acercar el ratón al borde derecho o inferior aparece una barra fina con «+» que añade una columna o
fila al final y pone el cursor en su primera celda. Solo ocupan hueco de la propia tabla: nunca tapan
el párrafo siguiente ni las celdas, para que un clic ahí siempre ponga el cursor. Por eso en el editor
queda algo más de aire bajo cada tabla que en las vistas de solo lectura. Si no hay sitio (una tabla
ancha en una sticky estrecha) la barra se adelgaza o no aparece; añadir sigue en los menús.

### Resumen de la selección

Con 2 o más celdas seleccionadas aparece bajo la tabla una pastilla con la **suma** y, con 2+
números, la media, el mínimo y el máximo, más «N números · M celdas»; sin números, «M celdas · K con
texto». Los números siguen el formato del idioma de la app: la suma con los decimales del número que
más tenga, mínimo y máximo tal como están escritos en su celda, la media con hasta 2. La **cabecera
nunca se suma** (seleccionar solo celdas de cabecera las cuenta como celdas). Es solo informativa y
comparte el hueco bajo la tabla con la barra «+».

### Clic derecho en una celda

Menú corto bajo Cortar/Copiar/Pegar: fila (insertar encima/debajo, eliminar), columna (insertar a
izquierda/derecha, eliminar), *Clear N cells* con varias celdas seleccionadas y *Delete table*.
Duplicar, alinear y ordenar están solo en los menús de las asas. Clic derecho dentro de la selección
de celdas la conserva; fuera, mueve el cursor a la celda pulsada.

### Dónde funcionan los controles

Asas, «+», cambiar el ancho y clic derecho funcionan también en las sticky (que no tienen toolbar);
en las notas vinculadas editables, todo salvo el ancho de columna; nada en solo lectura.

### Aspecto

La cabecera es una etiqueta discreta (mayúsculas pequeñas en texto atenuado), sin fondo ni acento;
filas sin cebreado, solo la rejilla fina del tema. Con el editor enfocado, la celda del cursor lleva un
contorno fino de acento; una selección de celdas (arrastrar o `Shift`+clic) se tiñe de acento con **un
único contorno** alrededor del rango, sin la selección de texto nativa encima. Solo variables del
tema, igual en todos.

### Ancho de las columnas

- **Por defecto, ajustadas al contenido**, entre un mínimo (una celda vacía sigue siendo cómoda de
  clicar) y un máximo (el texto largo salta de línea). Una tabla estrecha no ocupa todo el ancho; una
  que no cabe conserva el ancho natural de sus columnas (las etiquetas cortas no se parten) y hace
  **scroll horizontal** propio. Igual en el chat de IA, las vistas previas y las sticky; en las
  tarjetas del resumen de nota (sin scroll) las columnas automáticas sí se estrechan y se recorta lo
  que no cabe.
- **Cambiar el ancho:** al acercar el ratón al borde derecho de una columna aparece una línea de
  acento; arrastrar cambia el ancho en vivo (nunca más estrecha que la palabra más larga de su
  cabecera), se guarda al soltar y se deshace con un `Ctrl+Z`; `Esc` cancela. **Doble clic** en el
  borde, o *Reset width*, la devuelve a automática.
- Una columna con ancho lo mantiene aunque cambie el texto (una palabra larga de una celda se parte en
  vez de ensancharla; la cabecera sí la ensancha lo justo), viaja con ella al moverla o duplicarla y
  se ve igual en vistas previas, resumen y sticky porque escala con el tamaño de letra.
- Se guarda en el propio markdown, en el número de guiones de la fila separadora
  (`| ------------ | --- |`): cualquier otro editor sigue viendo una tabla normal. Las tablas que
  vienen de fuera (pegadas, del chat de IA, formateadas por otra herramienta) entran automáticas. En
  las notas vinculadas no se ofrece: son un fichero Markdown externo y sus separadores se quedan en
  `---`. La app móvil aún no conserva el ancho.

### Teclado en una tabla

- `Alt+↑/↓` mueve la fila (solo filas de cuerpo: nada sube por encima de la cabecera); `Alt+←/→`
  mueve la columna con su cabecera y su alineación (`⌘⌥←/→` en macOS, donde `⌥←/→` salta palabras);
  `Mod+Enter` inserta una fila debajo; `Mod+Shift+Enter`, una columna a la derecha; `Mod+D` duplica la
  fila (la cabecera no); `Mod+Shift+⌫` y `Alt+Shift+⌫` eliminan filas y columnas.
- El cursor va a la fila o columna nueva o a la copia; cada atajo es un solo `Ctrl+Z`; en los bordes
  no hacen nada. Fuera de una tabla las teclas siguen como siempre (`Mod+Enter` = salto de línea,
  `Alt+↑/↓` = mover ítem de lista); dentro de una lista en una celda, `Alt+↑/↓` mueve el ítem.
- `Tab`/`Shift+Tab` = celda siguiente/anterior (`Tab` en la última celda añade una fila). **Enter en
  una celda** crea otra línea en la celda (se guarda como `<br>`).
- Los atajos salen en Ajustes → Atajos → *Tables* y a la derecha de cada opción de los menús. Con un
  menú de tabla abierto siguen funcionando sobre la línea que el menú seleccionó y, si cambian la
  tabla, el menú se cierra.
- **Retroceso/Supr con celdas seleccionadas** las vacía: nunca borra filas ni la tabla, aunque estén
  todas seleccionadas. Borrar la tabla es solo *Delete table* (botón de la toolbar o clic derecho).

### Copiar y pegar

- **Copiar o cortar celdas:** se copian como texto separado por tabuladores (cae en celdas al pegar en
  Excel/Sheets, también con «pegar solo valores») y como tabla para pegar dentro de NoteFlow
  (conserva negritas, enlaces…). Cortar vacía las celdas sin borrar filas.
- **Pegar desde una hoja de cálculo** (o texto con tabuladores): fuera de una tabla crea una tabla
  nueva con la primera fila como cabecera (texto tal cual, sin interpretar `*` ni `|`); dentro,
  rellena desde la celda del cursor ampliando filas y columnas (o rellena la selección). No se pega
  además la imagen del rango que añade Excel. Prosa con algún tabulador, listas de Word, código
  indentado, CSV o una tabla markdown no se convierten por esto. Si una celda lleva enlace o formato
  parcial se pega como tabla HTML para no perderlo; la negrita de celda entera no se conserva.
- **Pegar una tabla HTML** (web, Word, Google Docs…): conserva enlaces y formato, y se ajusta a lo que
  markdown puede guardar: la primera fila pasa a cabecera, las celdas combinadas se separan (el
  contenido queda en la primera), las tablas anidadas pasan a texto, el `<caption>` se descarta y la
  alineación es una por columna. Dentro de otra tabla, sus celdas entran en las celdas.
- **Pegar markdown con tabla** en modo markdown la convierte en tabla real. El modo texto muestra
  siempre el fuente tal cual.

## Dibujo dentro de la nota (Excalidraw)

### Insertar y editar

- En **modo markdown**, el botón **Insertar dibujo** de la toolbar o `/draw` (también `/drawing`,
  `/canvas`, `/dibujo`, `/lienzo`, `/excalidraw`) inserta un dibujo y abre el **lienzo** a pantalla
  completa (formas, flechas, texto, lápiz e imágenes; sin librería online, sin incrustar webs ni IA).
- **Hecho** (o `Ctrl+Shift+Enter`) guarda y cierra; **Cancelar** cierra y, si hubo cambios, pregunta
  antes de descartarlos. `Esc` es del lienzo (deseleccionar, salir de una herramienta), no lo cierra.
  Dentro del lienzo mandan los atajos de Excalidraw. Un dibujo nuevo que se cierra vacío desaparece.
- Abrir el lienzo y cerrarlo sin cambiar nada **no modifica la nota** (ni un byte).
- **Pegar imágenes:** con el puntero sobre el lienzo, `Ctrl+V` (`⌘V`); Hecho guarda la imagen dentro
  del dibujo y sale en la vista previa.

### El dibujo en la nota

- Se ve como una **tarjeta con su vista previa**, generada al mostrarse (no se guarda una imagen).
- Para editarlo: doble clic, el botón **Editar** de la tarjeta o `Ctrl+Enter` con el bloque
  seleccionado. `Enter` con el bloque seleccionado no lo edita: crea una línea nueva debajo.
- Un clic lo selecciona: `Backspace`/`Supr` lo borran y `Ctrl+Z` lo devuelve. Escribir o pegar con el
  dibujo seleccionado **no lo sustituye**: el texto va a un párrafo nuevo debajo. Si el dibujo es lo
  primero o lo último de la sección, `↑`/`↓` o `Ctrl+Home`/`Ctrl+End` dejan el cursor al otro lado.
- El asa inferior cambia el alto de la vista previa y las laterales el ancho: más ancha que la columna
  de lectura, la tarjeta sobresale centrada hasta el ancho del editor (como las imágenes); doble clic
  en un asa lateral vuelve al ancho del texto. Cada cambio de tamaño es un paso de `Ctrl+Z`.

### Diagramas Mermaid

- Un bloque Mermaid (lo que escriben la IA o el CLI, o el usuario en modo texto) se ve dibujado. Se
  puede abrir en el lienzo: mientras no cambie nada sigue siendo Mermaid; si se cambia y se pulsa
  Hecho pasa a ser un dibujo y deja de editarse como texto (el lienzo lo avisa).
- Los tipos que Mermaid solo dibuja como imagen (gantt, pie, mindmap, journey, gitGraph, timeline) se
  muestran pero no se editan como dibujo: se cambia su texto en modo texto. Con tema oscuro usan el
  tema oscuro de Mermaid en vez de invertir colores.
- Si el Mermaid no es válido, la tarjeta muestra el código y el error, el bloque no se toca y
  **Editar** sale atenuado (su tooltip dice que se corrige en modo texto); doble clic y `Ctrl+Enter`
  tampoco abren el lienzo.
- Al pasar a Excalidraw, una etiqueta cuya palabra más larga no cabe en su forma baja algo de letra y,
  si hace falta, la forma se ensancha: las palabras no se parten.

### En disco y donde no hay lienzo

- En **modo texto** se ve tal cual está en disco: marcadores `<!-- drawing -->` / `<!-- /drawing -->`
  alrededor de un bloque de código `mermaid` (el texto) o `excalidraw` (la escena, un elemento por
  línea). Si ese texto se rompe (p. ej. un conflicto de sync dentro), deja de ser dibujo y se ve como
  texto y código con todo su contenido; al arreglarlo vuelve a ser dibujo.
- Se edita en la ventana principal, la ventana de sección y la columna 3 de la vista de contenido
  (el mismo editor). En las sticky y en las vistas de solo lectura (vista de nota, vista previa,
  historial de versiones, chat) se muestra como su **texto** (etiquetas y conexiones «A → B», o el
  Mermaid). En notas vinculadas el bloque es texto y código, como cualquier otra sintaxis propia.
- La app móvil lo muestra en solo lectura y el CLI muestra su texto. No hay exportación a PNG/SVG.

### Búsqueda e IA

- Un dibujo se busca por lo que dice (etiquetas y conexiones, o el texto Mermaid), en `Ctrl+F` (el
  bloque entero se resalta) y en la búsqueda global; nunca por sus datos internos (un color o un id no
  lo encuentran). En `Ctrl+F` cada etiqueta cuenta una vez. El recuento de palabras cuenta sus
  etiquetas, y nada de un dibujo crea `#tags` ni alarmas.
- El asistente ve un dibujo hecho a mano como una línea `[drawing #1: etiquetas ; A → B]` y no puede
  modificarlo ni borrarlo: si reescribe la sección y lo deja fuera, el dibujo se conserva al final de
  la sección. Un diagrama Mermaid lo ve como texto y sí puede cambiarlo; también puede **crear**
  diagramas escribiendo un bloque Mermaid.

### Si la nota cambia mientras dibujas

Una sincronización, la IA, otra ventana o cambiar de nota desde la bandeja no pierden el dibujo: al
pulsar Hecho se guarda en su nota igualmente; si justo ese dibujo se modificó o borró entretanto, la
app avisa y ofrece insertar tu versión como dibujo nuevo. Al cerrar la ventana con el lienzo abierto
intenta guardar (mejor esfuerzo: en una nota cifrada puede no llegar a escribirse). Si el guardado
falla, avisa y ofrece reintentar o copiar el dibujo.
