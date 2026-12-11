# Vista de contenido y vista de nota

- [Vista de contenido (todo el contenido y cada grupo)](#vista-de-contenido-todo-el-contenido-y-cada-grupo)
  - [Columna 1 · Lugares](#columna-1--lugares) · [Columna 2 · Notas](#columna-2--notas) ·
    [Columna 3 · Vista previa](#columna-3--vista-previa) · [Teclado](#teclado)
- [Vista de nota (note overview)](#vista-de-nota-note-overview)
  - [Rejilla](#rejilla) · [Tarjeta de sección](#tarjeta-de-sección) · [Interacciones](#interacciones)

Son dos de las vistas que **sustituyen el área del editor** (con la vista cerebro): son mutuamente
excluyentes, abrir una cierra las otras y seleccionar cualquier nota en el sidebar vuelve al editor.
Detalle técnico: `.agents/context/views/content-view.md` y `.agents/context/views/note-overview.md`.

## Vista de contenido (todo el contenido y cada grupo)

Una sola vista amplia para recorrer el contenido por **lugares**: todo, favoritas, cada grupo, cada
carpeta o las notas sin grupo.

### Cómo entrar y salir

- **Entrar:** botón-icono **"View all content"** de la fila del buscador del sidebar (lugar *All*), o
  clic en el **nombre de un grupo** (sidebar, cerebro) o **"View group"** en su menú contextual (ese
  grupo como lugar).
- Al entrar **no hay ninguna nota elegida**: ninguna fila desplegada y la vista previa cerrada (la lista
  ocupa el ancho). Elegir una nota (clic o teclado) la despliega y abre la vista previa.
- Al entrar, el sidebar pasa a flotante y sigue así mientras recorres lugares. Si lo fijas o pliegas a
  mano dentro de la vista, ese modo se guarda también para después; si sales sin tocar el interruptor,
  recupera el modo que tenías antes de entrar.
- **Salir:** `Esc` (cuando ya no queda nada que cerrar, ver § "Teclado"), la **✕** a la derecha del ⋯
  de la cabecera, abrir una nota en el editor (doble clic, `Intro` o "Open in the editor"), crear una
  nota o seleccionar cualquier nota en el sidebar.
- **Volver desde la vista de nota:** si abres la vista de nota desde aquí (clic derecho en una sección →
  "Note overview"), su botón de cerrar/`Esc` te devuelve a la vista de contenido en el mismo lugar.

### Cabecera

Icono del lugar (pestaña del grupo con su esquina plegada de color; rejilla para *All*; estrella para
*Favorites*), la ruta si es carpeta ("Trabajo /"), el nombre y el resumen
`N notes · M folders · last edited X`. A la derecha:

- **Buscador** local ("Search note or section", admite `#sección`): no toca la búsqueda del sidebar;
  `Esc` lo vacía y `↓` baja a la lista.
- **Selector de orden** de la lista, control segmentado **"By date"** / **"In order"** (ES "Por fecha" /
  "En orden"; ver § "Columna 2 · Notas"). Se recuerda al cerrar la vista y entre sesiones.
- **"+ Note"**: crea la nota en el grupo/carpeta del lugar; en *All*, *Favorites* y *Ungrouped*, sin grupo.
- **⋯** con el interruptor **"Show archived"** (propio de la vista, apagado al abrir): lista también las
  notas archivadas (atenuadas, con icono de archivo) y los grupos archivados en la columna de lugares.

### Columnas redimensionables

Un tirador entre lugares y notas y otro entre notas y vista previa (solo con la vista previa abierta);
**doble clic** vuelve al ancho por defecto. Los anchos se recuerdan entre sesiones. La **lista de notas
tiene prioridad**: si falta sitio, cede primero la vista previa hasta su mínimo y luego la columna de
lugares; solo si aun así no cabe, encoge la lista. Al volver a ensanchar la ventana cada columna
recupera su ancho.

### Columna 1 · Lugares

*All*, *Favorites*, la etiqueta "Places", cada grupo (pestaña + nombre + contador) con sus carpetas
sangradas bajo la guía del color del grupo, **"+ Group"** y al final *Ungrouped*. El lugar elegido
lleva fondo neutro y una barra de su color a la izquierda.

- **"+ Group"** (más apagado que los lugares) y **"New folder"** del menú contextual del grupo (no hay
  botón "+ Folder" visible) abren un campo en la columna (el de carpeta, tras las carpetas del grupo);
  `Intro` (o salir con texto) crea y abre el lugar nuevo; `Esc` o salir vacío cancela.
- **Clic derecho** en un grupo o una carpeta → **el mismo menú que en el sidebar**, sin "View group"
  (ya estás en la vista). **Rename** edita en la propia columna. Si borras el lugar en el que estás, la
  vista pasa a *All*.
- **Arrastrar** una nota (o la selección múltiple) desde la lista, o desde el sidebar, hasta un grupo,
  una carpeta o *Ungrouped* la mueve; el destino se resalta.
- **Arrastrar una carpeta** sobre otra del mismo grupo las **reordena** (mismo orden que el sidebar).
  Mientras se arrastra una carpeta, los lugares no son destino de notas.

### Columna 2 · Notas

Las del lugar, en uno de dos órdenes:

- **By date** (por defecto): de la más reciente a la más antigua, en bloques con cabecera fija y
  contador: **Today**, **Yesterday**, **This week**, **Last 30 days**, **Earlier**.
- **In order**: el mismo orden y agrupación que el sidebar (incluido el orden manual). En un **grupo**,
  primero sus notas sueltas y luego cada carpeta con su cabecera fija; en una **carpeta**, *Favorites* o
  *Ungrouped*, sus notas sin cabeceras; en **All**, una cabecera por grupo con las carpetas como
  subcabeceras fijas bajo la del grupo, y al final **Ungrouped**. Las cabeceras que una búsqueda deja
  vacías desaparecen. Las flechas y `Mayús+clic` siguen el orden que se ve.
- **Reordenar** (solo en *In order*): arrastrar una nota (una sola, no la selección múltiple) entre las
  de **su mismo contexto**. Escribe el mismo orden manual que el sidebar (`note-order.json`), así que el
  sidebar cambia a la vez.
- **Fila:** la hora a la izquierda (en *By date*, `HH:mm` hoy y ayer, el día de la semana esta semana y
  `d MMM` antes; en *In order*, la del item del sidebar), el título (candado si está cifrada) y debajo la
  ruta, **sin repetir lo que ya dice el lugar** ni las cabeceras. A la derecha del título, la línea de
  colores de las secciones, **solo decorativa**: con un título largo, la línea se encoge y desaparece
  antes de que el título se corte.
- **Acordeón:** solo la nota elegida se despliega y muestra sus secciones **una debajo de otra** (nombre
  a la izquierda, palabras a la derecha, esquina doblada de su color). Clic en la fila → la nota con su
  primera sección; clic en una celda → esa sección en la vista previa; **doble clic** o `Intro` → abre en
  el editor; clic derecho → menú de la nota o de la sección; hover en una celda → previsualización
  flotante. Al elegir otra nota, la desplegada se pliega **sin mover la fila clicada**. Con búsqueda, las
  celdas que coinciden se tiñen y el resto se atenúa.
- **Selección múltiple:** casilla en la columna de la hora al pasar el ratón (visible mientras haya
  selección); `Ctrl/Cmd+clic` alterna, `Mayús+clic` marca el rango visible, `Ctrl/Cmd+A` todas las
  visibles, y con algo marcado basta un clic. Barra flotante al pie: contador, **Favorite/Unfavorite**,
  **Archive/Unarchive**, **Move to group** (o "No group"), **Move to folder** (solo con un grupo o
  carpeta como lugar), **Delete** (con confirmación) y ✕. Cambiar de lugar limpia la selección.
- Al cambiar de lugar o de orden, la nota elegida se mantiene si sigue en la lista; si no (o si una
  búsqueda o un borrado la saca), **no queda ninguna elegida** y la vista previa se cierra: nunca salta
  sola a otra nota.

### Columna 3 · Vista previa

Ruta (Grupo / Carpeta / Nota), nombre de la sección con su color,
`Section n of m · X words · edited …` (la **última edición de esa sección**, contenido o nombre; si la
sección no la tiene registrada, la de la nota) y el **contenido real, editable ahí mismo**: es el editor
de verdad sin su barra (`/`, tablas, checklists, dibujos, kanban, `Ctrl+Z`), o un área de texto en Modo
texto.

- Se guarda solo, como en el editor; lo pendiente se escribe al cambiar de sección o de nota y al cerrar
  la columna o la vista.
- Elegir con flechas no mete el foco en el texto: hay que hacer clic; un tinte suave marca que se está
  escribiendo. Con una búsqueda activa, la nota que editas no desaparece de la lista aunque deje de
  coincidir.
- Solo lectura donde el editor tampoco escribiría (archivo vinculado que no se puede escribir, nota
  cifrada sin desbloquear en esta sesión); cifrada bloqueada: aviso "This note is encrypted".
- Botón **"Open in the editor"** (`Intro`) arriba a la derecha, junto a la X, para no tener que bajar
  al final de una sección larga. La **X** la cierra y la lista gana el ancho; no se reabre
  sola hasta que eliges otra sección o nota.

### Teclado

Con el foco en la lista (lo recibe al abrir): `↑ ↓` nota, `← →` sección, `Intro` abre en el editor. Sin
nota elegida, `↓` elige la primera y `↑` la última. `Esc`, por orden: cierra el menú ⋯, limpia la
selección múltiple, cierra la vista previa y, si no queda nada, cierra la vista. Escribiendo en la vista
previa, `Esc` primero devuelve el foco a la lista (antes cierra el menú `/` o el selector abierto) y
`Ctrl+A` selecciona el texto, no las notas. Un pie recuerda los atajos.

---

## Vista de nota (note overview)

Ve de un vistazo **todas las secciones de una nota**: es el **mapa de secciones del editor con la vista
previa dentro**. Las secciones son celdas de un mismo bloque reticulado (juntas finas, sin bordes ni
sombras), en el **orden de las pestañas**, cada una con su contenido real legible. El sidebar sigue
visible. Sirve para saltar a una sección, repasar la estructura de una nota con muchas secciones o
reorganizarla.

### Cómo entrar y salir

- **Entrar:** botón **⊞** de las acciones del mapa de secciones del editor (junto a la estrella de
  favorito); **"Note overview"** en el clic derecho sobre una nota, un tag de sección o un tab del
  editor (no en una ventana de sección ni si esa vista ya está abierta); o **pulsar la nota en el
  sidebar** (o en el peek de un grupo, o `Intro` sobre un resultado de búsqueda) si Settings → Editor →
  **Clicking a note opens** está en `Note overview` y la nota tiene **más de una sección**. Abierta así,
  la nota queda activa: salir vuelve a su editor.
- **Salir:** `Esc` (si no hay selección), el **⊞ activo** de la cabecera (resaltado en el acento: «estás
  en la vista de nota»; vuelve al editor, o a la vista de contenido en el mismo lugar si viniste de
  ahí), o clic en una tarjeta (abre esa sección en el editor).

### Cabecera

En el mismo plano que el contenido, sin banda: candado si está cifrada, **título editable en línea**
(clic o lápiz al hacer hover; `Esc` revierte; no editable si está bloqueada), `N sections · edited
<fecha>`, **"Select all" / "Deselect all"**, el **⊞ activo**, la **estrella** de favorito y **`⋯`** = el
menú de la nota (el del clic derecho en el sidebar) con además **Rename note** arriba; **Delete note**
vive ahí (con confirmación).

### Rejilla

- **Columnas adaptativas** (tantas como quepan, mínimo 1) y filas **justificadas** de alto fijo: todas
  llegan al mismo borde; una tarjeta que no cabe cierra la fila y las de esa fila se estiran.
- La sección **abierta en el editor** (si la nota está en algún panel) ocupa **dos columnas** (si hay
  más de dos), con la cabecera en su color sólido y la etiqueta **OPEN**.
- **Mosaico:** las secciones con **mucho contenido** (unas 12 líneas o más) ocupan **columna y media**,
  siempre más estrechas que la abierta; el resto son cuadradas. Si una ancha no cabe en la fila entra
  como cuadrada (no deja huecos). Con una o dos columnas todas miden lo mismo.
- El hueco final de la última fila es la celda **"New section"** (crea una sección y te lleva al editor
  en ella); si la última fila está llena, aparece como una franja fina debajo. No hay botón de añadir
  sección en la cabecera.

### Tarjeta de sección

- **Cabecera** con el nombre en color de texto sobre una franja neutra algo más clara que la tarjeta,
  para que se lea como título; la sección abierta la tiene en color sólido. El color de la sección lo
  pone la **esquina doblada** (crece en hover). Oculta a la IA → icono de ojo tachado, celda más tenue,
  esquina gris y nombre atenuado.
- **Vista previa** del contenido real a tamaño legible (títulos, listas, tareas con casilla —hechas
  tachadas—, código en mono) que se desvanece abajo, **con la fuente del editor**; las secciones en
  Modo texto muestran el texto tal cual; las vacías, "Empty section · click to write".
- **Pie:** progreso de tareas (`2/6 tasks`) si tiene 3 o más, si no el número de palabras ("Empty" si
  no hay nada); a la derecha las marcas **Text** (Modo texto) y **Hidden from AI**.

### Interacciones

- **Clic** → abre la sección en el editor (cierra la vista).
- **Doble clic en el nombre** → renombrar en línea (Enter o perder el foco guarda, Esc cancela). Un clic
  simple sobre el nombre espera un instante antes de abrir, para dejar sitio al doble clic.
- **Arrastrar** una tarjeta → **reordena las secciones** (el mismo orden que las pestañas): deja su
  hueco y la junta de destino se ilumina, igual que en el mapa. Soltarla sobre "New section" la lleva al
  final.
- **Clic derecho** → el menú de sección de siempre.
- **Selección múltiple:** la casilla de la cabecera aparece al pasar el ratón (visible en todas mientras
  haya selección); `Ctrl/Cmd+clic` alterna, `Mayús+clic` marca el rango y con algo marcado basta un
  clic; "Select all" (o `Ctrl/Cmd+A`) marca todas o, si ya lo están, las desmarca. Con al menos una
  marcada, barra flotante: contador, **Hide from AI / Show to AI** (solo en notas no cifradas), **Text
  mode / Markdown mode** (cambia el modo de todas; nunca toca el contenido), **Delete** (con
  confirmación; deshabilitado si están todas, para no dejar la nota vacía) y **✕**.
- **Teclado:** flechas mueven el foco entre tarjetas, `Intro` abre, `F2` renombra, `Esc` limpia la
  selección y, si no hay, vuelve al editor.
- Las notas **cifradas y bloqueadas** muestran un estado "encrypted" (sin rejilla) hasta desbloquearlas
  en el editor.
