# Vista de contenido y vista de nota

## Vista de contenido (todo el contenido y cada grupo)

Una sola vista amplia que **sustituye el área del editor** para recorrer el
contenido por **lugares**: todo, favoritas, cada grupo, cada carpeta o las notas sin grupo. Sustituye a
las antiguas vista de grupo y "All content".

**Cómo entrar:**
- Botón-icono **"View all content"** (`LayoutGrid`) de la fila del buscador del sidebar → lugar *All*.
- Click en el **nombre de un grupo** (sidebar, cerebro) o **"View group"** en su menú contextual → ese
  grupo como lugar.
- Al entrar **no hay ninguna nota elegida**: ninguna fila desplegada y la vista previa cerrada (la lista
  ocupa el ancho). Elegir una nota (clic o teclado) la despliega y abre la vista previa.
- Al entrar en la vista (por **Todo el contenido** o con un clic en el nombre de un grupo), el sidebar pasa a flotante y mantiene ese modo al recorrer los
  grupos, carpetas y otros lugares de la vista. Si fijas o pliegas el sidebar manualmente, ese modo
  queda guardado también para cuando salgas. Si sales sin tocar el interruptor, recupera el modo
  que tenías antes de entrar.

**Cómo salir:** `Esc` (cuando ya no queda nada que cerrar, ver Teclado), abrir una nota en el editor
(doble clic, `Intro` o "Open in the editor"), crear una nota, o seleccionar cualquier nota en el sidebar.

**Cabecera:** icono del lugar (pestaña grande del grupo con su esquina plegada de color; rejilla para
*All*; estrella para *Favorites*), la ruta si es carpeta ("Trabajo /"), el nombre y el resumen
`N notes · M folders · last edited X`. A la derecha: **buscador** local ("Search note or section", admite
`#sección`; no toca la búsqueda del sidebar; `Esc` lo vacía y `↓` baja a la lista), el **selector de
orden** de la lista (control segmentado pequeño **"By date"** / **"In order"** (ES "Por fecha" / "En orden"), ver
Columna 2; se recuerda al cerrar la vista y entre sesiones), **"+ Note"** (crea la
nota en el grupo/carpeta del lugar; en *All*, *Favorites* y *Ungrouped*, sin grupo) y **⋯** con el
interruptor **"Show archived"** (de la vista, apagado al abrir): con él se listan también las notas
archivadas (icono de archivo, algo atenuadas) y los grupos archivados en la columna de lugares.

**Columnas redimensionables:** un tirador vertical entre lugares y notas y otro entre notas y vista
previa (este solo con la vista previa abierta); se arrastran para cambiar el ancho y **doble clic**
vuelve al ancho por defecto. Lugares: 180–360 px (260 por defecto). Vista previa: desde 280 px hasta 1200 px
o el 70 % de la vista, dejando siempre sitio a la lista (por defecto, un ancho que sigue al de la ventana;
en una vista muy estrecha, la mitad aunque sea menos de 280). La lista de notas conserva unos 320 px: si falta sitio cede primero la
vista previa hasta su mínimo y luego la columna de lugares hasta 180; solo si aun así no cabe, encoge la
lista. Al volver a ensanchar la ventana cada columna recupera su ancho. Los anchos se recuerdan entre
sesiones.

**Columna 1 · Lugares:** *All*, *Favorites*, la etiqueta "Places", cada grupo (pestaña + nombre +
contador) con sus carpetas debajo, sangradas bajo la guía vertical del color del grupo (que baja hasta
la última carpeta; un grupo sin carpetas no la pinta), **"+ Group"** y al final *Ungrouped*. El lugar
elegido lleva fondo neutro y una barra de 3 px de su color a la izquierda.
- **"+ Group"** (más apagado que los lugares) y **"New folder"** del menú contextual del grupo (no hay
  botón "+ Folder" visible) abren un campo en la columna (el de carpeta, tras las carpetas del grupo);
  `Intro` (o salir con texto) crea y abre el lugar nuevo; `Esc` o salir vacío cancela.
- **Clic derecho** en un grupo o una carpeta → **el mismo menú que en el sidebar** (sin "View group",
  porque ya estás en la vista): new note / new folder, rename, color (8 del tema + color libre), archive y
  delete en grupos; new note, rename y delete en carpetas. **Rename** edita en la propia columna (`Intro`
  guarda, `Esc` cancela). Si borras el lugar en el que estás, la vista pasa a *All*.
- **Arrastrar** una nota (o la selección múltiple) desde la lista hasta un grupo, una carpeta o
  *Ungrouped* la mueve; el destino se resalta. También acepta notas arrastradas desde el sidebar.
- **Arrastrar una carpeta** sobre otra del mismo grupo las **reordena** (línea antes/después; mismo orden
  que el sidebar). Mientras se arrastra una carpeta, los lugares no son destino de notas.

**Columna 2 · Notas:** las del lugar, en uno de dos órdenes (selector de la cabecera):
- **By date** (por defecto): de la más reciente a la más antigua, en bloques con cabecera fija y
  contador: **Today**, **Yesterday**, **This week**, **Last 30 days**, **Earlier**.
- **In order** ("En orden"): el mismo orden y agrupación que el sidebar (incluido el orden manual por
  arrastre). En un **grupo**: primero sus notas sueltas y luego cada carpeta con su cabecera fija (icono +
  nombre + contador). En una **carpeta**, *Favorites* o *Ungrouped*: sus notas en el orden del sidebar,
  sin cabeceras. En **All**: una cabecera por grupo (pestaña del color + nombre + contador), las carpetas
  como subcabeceras más pequeñas y sangradas que se quedan fijas bajo la del grupo, y al final
  **Ungrouped**; los grupos archivados solo con "Show archived". La hora muestra la fecha del item del
  sidebar (`14:32`, "Yesterday", `Oct 28`) y la ruta no repite lo que dicen las cabeceras. Las cabeceras
  que una búsqueda deja vacías desaparecen. Las flechas y `Mayús+clic` siguen el orden que se ve. **Reordenar**: arrastrar una nota (una sola, no la selección múltiple) y soltarla
  entre las notas de **su mismo contexto** (sueltas del grupo, una carpeta, *Ungrouped*, o *Favorites*
  en ese lugar); una línea marca el hueco. Escribe el mismo orden manual que el sidebar
  (`note-order.json`), así que el sidebar cambia a la vez. El pie añade "or between notes to reorder them".
- Cada fila: la hora a la izquierda (por fecha: `HH:mm` hoy y ayer, día de la semana esta semana, `d MMM` antes),
  el título (candado si está cifrada) y debajo la ruta, sin lo que ya dice el lugar (en *All* /
  *Favorites* / *Ungrouped*: pestaña + "Grupo / Carpeta"; en un grupo: la carpeta o "In the group"; en
  una carpeta: nada). A la derecha del título, la línea de colores de las secciones del sidebar, **solo
  decorativa** (no engorda ni despliega); el título manda: con uno largo la línea se encoge y
  desaparece antes de que el título se corte con "…". Cada fila es una tarjeta con un fondo un punto
  más marcado que el de la columna (separadas entre sí); la elegida, más marcada aún.
- **Acordeón:** las filas van limpias; **solo la nota elegida se despliega** y muestra bajo su título
  sus secciones **una debajo de otra** (celdas del mapa del sidebar a todo el ancho, con el nombre a la
  izquierda, el recuento de palabras a la derecha y la esquina doblada de su color), tras una guía fina
  del color del grupo. Clic en la fila → la nota con su primera sección (y se despliega); clic en una
  celda → esa sección (se rellena de su color) en la vista previa; **doble clic** o `Intro` → abre en el
  editor; clic derecho → menú de la nota o de la sección; hover en una celda → previsualización
  flotante. Al hacer clic en otra nota, la que estaba desplegada se pliega sin mover la fila clicada
  (también sin scroll o cerca del principio: arriba queda un hueco que se cierra, deslizándose, al sacar
  el ratón de la fila).
  Con búsqueda, en la nota desplegada las celdas que coinciden se tiñen y el resto se atenúa.
- **Selección múltiple:** casilla en la columna de la hora al pasar el ratón (siempre visible mientras
  haya selección); `Ctrl/Cmd+clic` alterna, `Mayús+clic` marca el rango visible, `Ctrl/Cmd+A` marca
  todas las visibles, y con algo marcado basta un clic. Barra flotante al pie de la lista: contador,
  **Favorite/Unfavorite**, **Archive/Unarchive** (toggle), **Move to group** (o "No group"), **Move to
  folder** (solo con un grupo o carpeta como lugar), **Delete** (con confirmación) y ✕. Cambiar de lugar
  limpia la selección.
- Al cambiar de lugar o de orden, la nota elegida se mantiene si sigue en la lista; si no (o si una
  búsqueda o un borrado la saca), **no queda ninguna elegida** y la vista previa se cierra: nunca salta
  sola a otra nota.

**Columna 3 · Vista previa** (se anima al abrir y cerrar): ruta (pestaña + Grupo / Carpeta / Nota),
nombre de la sección con su cuadradito de color, `Section n of m · X words · edited …` (la hora de la
**última edición de esa sección** —contenido o nombre—; en secciones anteriores a esta función, notas
vinculadas o editadas desde el móvil, la de la nota) y el **contenido
real** de la sección, **editable ahí mismo**: es el editor de verdad sin su barra (mismo render, fuente,
`/`, tablas, checklists, dibujos, kanban, Ctrl+Z), o un área de texto en modo texto (imágenes como
`[image]`). Se guarda solo, como en el editor, y lo pendiente se escribe al cambiar de sección o de nota,
al cerrar la columna o la vista. Elegir con flechas no mete el foco en el texto: hay que hacer clic; un
tinte suave marca que se está escribiendo. Con una búsqueda activa, la nota que editas no desaparece de
la lista aunque deje de coincidir. Solo lectura donde el editor tampoco escribiría (archivo vinculado que
no se puede escribir, nota cifrada sin desbloquear en esta sesión); cifrada bloqueada: aviso "This note
is encrypted". Botón **"Open in the editor"** (`Intro`). La **X** la cierra y la lista gana el ancho; no
se reabre sola hasta que eliges otra sección o nota.

**Teclado** (con el foco en la lista, que lo recibe al abrir): `↑ ↓` nota, `← →` sección, `Intro` abre
en el editor. Sin nota elegida, `↓` elige la primera y `↑` la última (`← →` e `Intro` no hacen nada). `Esc`, por orden: cierra el menú ⋯, limpia la selección múltiple, cierra la vista previa
y, si no queda nada, cierra la vista. Escribiendo en la columna 3, `Esc` primero devuelve el foco a la
lista (y antes cierra el menú `/` o el selector abierto); `Ctrl+A` selecciona el texto, no las notas. Un pie recuerda los atajos. Con ratón, la **✕** a la derecha del
⋯ de la cabecera ("Close the view (Esc)") sale de la vista directamente.

**Volver desde la vista de nota:** si abres la vista de nota desde aquí (clic derecho en una sección →
"Note overview"), su botón de cerrar/`Esc` te devuelve a la vista de contenido en el mismo lugar.

---

## Vista de nota (note overview)

Vista amplia que **sustituye el área del editor** para ver de un vistazo **todas las secciones de
una nota**. Es el **mapa de secciones del editor con la vista previa dentro**: las secciones son
celdas de un mismo bloque reticulado (juntas finas, esquinas exteriores redondeadas, sin bordes ni
sombras), en el **orden de las pestañas**, cada una con su contenido real legible. El sidebar
permanece visible como contexto. Pensada para saltar rápido a una sección, repasar la estructura de
una nota con muchas secciones o reorganizarla. Es una de las vistas full-area mutuamente excluyentes
(contenido / nota / cerebro): abrir una cierra las otras, y seleccionar cualquier nota vuelve al editor.

**Cómo entrar:**
- Botón **⊞** (icono de cuadrícula) de las acciones del mapa de secciones del editor, justo **al lado
  de la estrella de favoritos**.
- **Click derecho** sobre una **nota** o un **tag de sección** (sidebar / vistas), o sobre un **tab
  del editor** → **"Note overview"** (no en una ventana de sección ni si la vista de esa nota ya está
  abierta).
- **Pulsar la nota en el sidebar** (o en el peek de un grupo, o `Intro` sobre un resultado de
  búsqueda), solo si Settings → Editor → **Clicking a note opens** está en `Note overview` y la nota
  tiene **más de una sección**. Por defecto (`Editor`) pulsar la nota va al editor, a la primera
  sección. Abierta así, la nota queda activa: salir de la vista vuelve a su editor.

**Cómo salir:** `Esc` (si no hay selección), el botón **⊞ activo** de la cabecera (resaltado en el
color de acento: "estás en la vista de nota"; vuelve al editor, o a la vista de contenido —en el mismo
lugar— si veniste de ahí),
o click en una tarjeta (abre esa sección en el editor).

**Cabecera** (en el mismo plano que el contenido, sin banda): candado si está cifrada + **título de la
nota editable inline** (click o lápiz al hacer hover → input; commit en blur/Enter, `Esc` revierte; no
editable si está bloqueada) + `N sections · edited <fecha>` + **"Select all" / "Deselect all"** (solo si
hay secciones) + separador + **⊞ activo** + **estrella** de favorito + **`⋯`** = el **menú de la nota**
(el mismo del click derecho en el sidebar) con además **Rename note** arriba; **Delete note** vive ahí
(con confirmación).

**Rejilla:**
- **Columnas adaptativas**: tantas de ≥ 220 px como quepan (mínimo 1). Filas **justificadas** de alto
  fijo: todas llegan al mismo borde; una tarjeta que no cabe cierra la fila y las de esa fila se estiran.
- La sección **abierta en el editor** (si la nota está en algún panel) ocupa **dos columnas** (si hay
  más de dos), con la cabecera en su **color sólido** y la etiqueta **OPEN**.
- **Mosaico**: las tarjetas no son todas el mismo cuadrado. Las secciones con **mucho contenido** (unas
  12 líneas o más) ocupan **columna y media** —un rectángulo, siempre más estrecho que la abierta—; el
  resto son cuadradas. Si una ancha no cabe en la fila entra como cuadrada (no deja huecos). Con una o
  dos columnas todas miden lo mismo.
- El hueco final de la última fila es la celda **"New section"** (crea una sección y te lleva al editor
  en ella); si la última fila está llena (o le queda menos de una columna), aparece como una franja fina debajo. Ya no hay botón "Add
  section" en la cabecera.

**Tarjeta de sección:**
- **Cabecera** con el nombre (en color de texto, una línea) sobre una **franja neutra algo más clara**
  que la tarjeta, para que el nombre se lea como el título; la sección abierta la tiene en color
  sólido. El color de la sección lo pone la **esquina doblada** (como en el mapa, pero más grande; crece
  en hover). Oculta a la IA → icono de ojo tachado, celda y franja más tenues, esquina gris y nombre
  atenuado. El contenido deja un pequeño margen bajo la cabecera.
- **Vista previa** del contenido real a tamaño legible (títulos, listas, tareas con casilla — hechas
  tachadas —, código en mono), que se desvanece abajo, **con la fuente del editor** (Settings → Editor:
  Inter o mono); las secciones en modo texto muestran el texto tal cual, también con esa fuente (como el
  textarea del modo texto); las vacías, "Empty section · click to write".
- **Pie**: progreso de tareas (`2/6 tasks`) si tiene 3 o más, si no el número de palabras ("Empty" si
  no hay nada); a la derecha las marcas **Text** (modo texto) y **Hidden from AI**.

**Interacciones:**
- **Clic** → abre la sección en el editor (cierra la vista).
- **Doble clic en el nombre** → **renombrar en línea** (campo con el aro del color de la sección; Enter
  o perder el foco guarda, Esc cancela). Un clic simple sobre el nombre espera un instante antes de
  abrir, para dejar sitio al doble clic.
- **Arrastrar** una tarjeta → **reordena las secciones** (el mismo orden que las pestañas del editor):
  deja su hueco y la junta de destino se ilumina con la barra de acento, igual que en el mapa. Soltarla
  sobre la celda "New section" la lleva al final.
- **Click derecho** → el menú de sección de siempre (color, IA, abrir en paralelo, duplicar, borrar…).
- **Selección múltiple**: la **casilla** de la cabecera (junto a la esquina) aparece al pasar el ratón (y queda visible en
  todas mientras haya selección); **Ctrl/Cmd+clic** togglea, **Mayús+clic** selecciona el rango, y con
  algo seleccionado basta un clic. "Select all" (o `Ctrl/Cmd+A`) marca todas; si ya lo están, las
  desmarca. Las seleccionadas llevan un aro de acento. Con ≥1 marcada aparece una **barra flotante**
  abajo (también reticulada): contador, **Hide from AI / Show to AI** (oculta o vuelve a indexar para la
  IA; solo en notas no cifradas), **Text mode / Markdown mode** (cambia de golpe el modo de todas las
  seleccionadas; nunca toca el contenido), **Delete** (con confirmación; deshabilitado si están todas,
  para no dejar la nota vacía) y **✕** para limpiar.
- **Teclado**: `← → ↑ ↓` mueven el foco entre tarjetas, `Intro` abre, `F2` renombra, `Esc` limpia la
  selección y, si no hay, vuelve al editor.
- Notas **cifradas y bloqueadas** muestran un estado "encrypted" (sin rejilla) hasta desbloquear en el
  editor.

---
