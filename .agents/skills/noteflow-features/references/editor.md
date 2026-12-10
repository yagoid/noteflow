# Editor de contenido

## Editor de contenido

### Dos modos de sección (solo hay dos)

Terminología de UI (EN/ES): **Markdown mode / Modo markdown** y **Text mode / Modo texto**. No usar
"raw", "crudo", "rich text", "enriquecido" ni "WYSIWYG" en textos de usuario.

**Modo markdown** (`isRawMode: false`, por defecto en la app) — el editor (TipTap) **renderiza** el
markdown: títulos, listas, checkboxes, tablas… con toolbar.
**Modo texto** (`isRawMode: true`; en el CLI, con `--raw` — desde v2.5.0 el CLI crea en Modo markdown por defecto) — textarea plana: el contenido se ve **tal cual**,
sin renderizar (un `# Título` se ve con la almohadilla).

En ambos modos el `.md` de la sección guarda markdown (el editor serializa con `htmlToMarkdown`).

- Alternar con `Ctrl+M` (o el icono Eye/Edit en la toolbar).
- El último icono de la toolbar de formato (engranaje, tras Undo/Redo) abre **Ajustes → Editor**
  directamente. Solo en la ventana principal (la ventana de sección suelta no monta Ajustes).
- Undo/Redo con `Ctrl+Z` / `Ctrl+Y` (o `Ctrl+Shift+Z`). Cada sección tiene **su propio historial**, que
  se conserva al cambiar de sección, de nota o de vista y volver (hasta ~30 secciones recientes); se
  descarta si la sección cambió por fuera mientras tanto (sync, CLI, IA, otra ventana) y al bloquear o
  cifrar la nota.

### Formatos soportados
| Elemento | Markdown | Atajo |
|---|---|---|
| Negrita | `**texto**` | Ctrl+B |
| Cursiva | `*texto*` | Ctrl+I |
| Subrayado | `++texto++` (formato en disco; escribirlo no lo convierte al vuelo) | Ctrl+U |
| Tachado | `~~texto~~` | — |
| Resaltado | `==texto==` | Toolbar |
| Código inline | `` `code` `` | Ctrl+E |
| Bloque de código | ` ```lang ` | Ctrl+Shift+B |
| Heading H1–H3 | `#`, `##`, `###` | Toolbar |
| Lista viñetas | `- item` | Toolbar |
| Lista numerada | `1. item` | Toolbar |
| Lista de tareas | `- [ ] tarea` | Toolbar |
| Tablero kanban | `<!-- kanban -->` … `<!-- /kanban -->` | `/kanban` · Toolbar |
| Dibujo | `<!-- drawing -->` + fence `mermaid` o `excalidraw` + `<!-- /drawing -->` | `/draw` |
| Cita / Blockquote | `> texto` | Toolbar |
| Tabla | Pipe-table GFM (`\| a \| b \|` + `\|---\|---\|`) | `/table` · Toolbar (selector de tamaño; menú contextual para filas/columnas) |
| Link | `[texto](url)` | Toolbar |
| Imagen | `![alt](src)` | Drag & drop / Paste |
| Separador | `---` | — |

### Listas (comportamiento al editar y al guardar)
- Tareas, viñetas y numeradas seguidas son **listas distintas** (no se mezclan en una); entre ellas
  no aparece ninguna línea en blanco fantasma al reabrir.
- Un ítem solo contiene **su texto y sublistas** (lo que markdown sabe guardar): un bloque de
  código, heading, cita, tabla o separador insertado o pegado en un ítem se coloca fuera de la lista,
  partiéndola; `> `, ```` ``` ```` o `# ` escritos en la 2ª línea de un ítem quedan como texto. Por lo
  mismo, dentro de un ítem el botón **Cita** no hace nada, y **Heading** / **Bloque de código** de la
  toolbar sacan la línea fuera de la lista.
- En un **heading**, Shift+Enter lo parte como Enter (un heading markdown es una sola línea).
- **Backspace** al inicio de un ítem lo une al anterior como segunda línea; si el anterior tiene
  subítems, lo anida **detrás** de ellos (antes su texto acababa encima de los subítems al reabrir).
- Limitación del formato: una **línea en blanco** dentro de un ítem o párrafo (dos Shift+Enter
  seguidos con texto detrás) se guarda igual que dos bloques y al reabrir se parte en dos.
  Detalle y lista completa de ambigüedades en `.agents/context/patterns.md`.

### Autocierre de paréntesis (modo markdown)
- Escribir `(` inserta `()` con el cursor en medio; con texto seleccionado (en un mismo párrafo)
  lo envuelve: `(texto)`, manteniendo la selección.
- No autocierra si justo a la derecha hay una letra o un dígito (escribir delante de una palabra).
- Escribir `)` delante de un `)` autoinsertado lo salta en vez de duplicarlo; Backspace en un par
  vacío autoinsertado `(|)` borra los dos. Los `)` escritos a mano no se saltan ni se borran.
- Funciona también en bloques de código y código inline. Un solo `Ctrl+Z` deshace el par.

### Autocompletado con IA (modo markdown, Beta)
- **Solo con plan NoteFlow AI** (da igual qué proveedor use el chat) y **apagado por defecto**. Se
  activa en **Ajustes → IA → "Your notes and AI" → Autocomplete** (etiqueta "Beta"); sin plan el
  interruptor sale deshabilitado con "Requires an active NoteFlow AI plan". Es un ajuste **de este
  dispositivo** (no se sincroniza): al activarlo, mientras escribes se envía a NoteFlow AI el texto
  cercano al cursor, junto con el **título de la nota y los nombres de sus secciones** (para que la
  sugerencia sepa de qué va la nota; el nombre de una sección oculta a la IA no se envía). Activarlo o desactivarlo aplica al momento, sin recargar.
- Tras una pausa breve al teclear (~0,4 s) con el cursor al **final de un párrafo** (también dentro
  de un ítem de lista), aparece como **texto fantasma** atenuado el **resto de la frase** en curso
  (nunca empieza otra; si es muy larga se queda en un final natural, una coma o un punto, con un
  tope de ~40 palabras), que se va pintando según llega. **Tras cerrar una frase** (`.`, `…`, `?`
  o `!`, con o sin espacio detrás) no se sugiere nada.
- **Tab** la acepta (un solo `Ctrl+Z` la deshace); **Esc** la descarta; cualquier otra edición o
  mover el cursor también la descarta. Si tecleas justo lo que la sugerencia empieza diciendo, se
  conserva el resto. Tras aceptar con Tab no llega otra sugerencia hasta que vuelves a teclear.
- Sin sugerencia visible, Tab hace lo de siempre en listas, tareas, tablas y bloques de código
  (sangrar, saltar de celda…). Con el autocompletado activo, **Tab no sale del editor desde un
  párrafo** (normal o dentro de una cita): no hace nada, así no se escribe fuera al pulsarlo cuando
  la sugerencia acaba de desaparecer. **Shift+Tab sí** sale, como siempre. Con el autocompletado
  apagado, Tab se comporta como siempre.
- Limitación conocida: si una sugerencia empezara de verdad por `+` o `_`, ese primer carácter
  puede perderse (se usa internamente como marcador de "pegado a la palabra" / "palabra nueva").
- **Nunca** se usa en notas cifradas, secciones ocultas a la IA ("Hide from AI"), notas vinculadas,
  bloques de código, tablas, con texto seleccionado, con el menú `/` abierto, en modo texto, ni con
  menos de ~20 caracteres escritos.
- El autocompletado gasta de la asignación mensual de NoteFlow AI, con un **techo propio (30 %)**:
  con el interruptor activo, la fila muestra una barra con el porcentaje de ese techo usado este
  mes y, a la derecha, el día en que se renueva ("Resets on December 1"). Al agotarlo (o al agotar
  la asignación total) las sugerencias dejan de aparecer, sin avisos en el editor; la fila dice
  "Suggestions resume on <fecha>".

### Tareas con deadline, alarma e importancia
Los items de lista de tareas (`- [ ]`) tienen soporte extendido:
- **Escribirlas:** `[ ] ` (o `[x] `) al principio de un párrafo, o al principio de una **viñeta o un
  ítem numerado**, la convierte en tarea al momento (solo ese ítem; se une a una lista de tareas
  contigua). Backspace justo después lo deshace. Lo que se ve es lo que se guarda.
- **Enter:** al principio de una tarea abre una tarea vacía **encima** y todo lo de la tarea —casilla,
  fecha, alarma, importancia y marcador de agente— **sigue al texto**; en medio o al final, la tarea de
  arriba lo conserva y la nueva nace limpia.
- **Deadline**: fecha límite, a la derecha del texto y **sin pastilla**: icono de calendario + una palabra
  — *today*, *tomorrow*, el día de la semana si falta menos de una semana (*Fri 21*) o la fecha (*Nov 21*)
  —, y la alarma como campana + hora en gris. Color solo cuando la fecha pide algo: **hoy en amarillo**,
  **vencida en rojo**; el resto en gris con el icono verde. La fecha completa (y la alarma) en el tooltip.
  Junto a una etiqueta de estado de agente se compacta en una **hoja de calendario** de 16 px (franja en
  el color de urgencia, el número del día y un punto si hay alarma).
- **Alarm**: notificación nativa del sistema en ese momento (el proceso principal la dispara,
  funciona aunque la ventana esté oculta; incluye las ya vencidas al registrar).
- **Importancia/prioridad**: grado Low / Medium / High. Queda visible como un **punto de color**
  sin texto (Low → verde, Medium → amarillo, High → rojo), para que ocupe poco. Persiste en markdown
  con el marcador ` 🔺{level}` (low|medium|high), tras `📅`/`⏰`.
- **Un solo botón por tarea** a la derecha del texto: sin valores es un icono de calendario-reloj
  (16 px en un área de clic de 24×24, sin borde ni fondo en reposo; la fila no gana altura); con valores
  muestra **siempre** el punto de importancia y la fecha, y clicar en ellos abre el mismo menú. El botón
  alterna el menú (abrir/cerrar).
- **Cuándo salen los botones (franja de la fila):** los botones vacíos de una tarea (fecha y robot) se
  ven mientras el puntero está a la **altura de sus propias líneas** de texto, en **todo el ancho del
  editor** (desde el asa o la casilla hasta el borde derecho, margen de Readable incluido); sus
  subtareas tienen su propia franja y solo se enciende una tarea a la vez, la más interior. También se
  ven con su menú o informe abierto y con el foco del teclado. Igual en Full, Readable, panel dividido,
  ventana de sección y stickies.
- **Línea de la fila:** con esa franja activa (o el menú/informe abierto) aparece una **línea vertical
  fina** entre el texto y los botones, del alto de las líneas propias de la tarea (sin subtareas), con
  las puntas desvanecidas y un fundido corto (sin animación con reducir movimiento); en Readable queda
  en el margen, junto al borde de la columna. Los botones y chips van **centrados en las líneas
  propias** siempre: en una tarea de varias líneas, en el medio, no en la primera.
- **Tarjeta de ayuda** (en vez del tooltip nativo, solo en los botones vacíos): ~150 ms tras apuntar
  (o al momento con el foco del teclado) sale debajo del botón, alineada a su derecha (encima si no
  cabe, nunca fuera de la ventana), una tarjeta pequeña con un título y una frase: *Date, alarm and
  importance* — «Pick today, tomorrow or next week, or a date with an alarm.». Se va al salir, al
  hacer clic, con `Esc` o al abrirse el menú. Los chips con valor siguen con su tooltip de siempre.
- **Menú de tarea** (popover pequeño; importancia, atajos y "Clear" se aplican **en vivo** y los
  chips se actualizan detrás; los campos de fecha y hora se guardan al salir del campo, con `Enter` o
  al cerrar el menú —también si se cierra volviendo a pulsar el botón—, nunca a medio teclear; lo
  elegido en el calendario nativo se guarda al momento):
  - **Importance**: fila segmentada `⊘ · Low · Medium · High`; la opción elegida toma su color.
    `←/→` la recorren (y la eligen); al abrir, el foco está en la opción actual.
  - **Deadline**: atajos **Today / Tomorrow / Next week** (el lunes siguiente; un domingo, el de la semana siguiente, para
    no coincidir con Tomorrow) con el día que
    representan a la derecha (resaltado si es el deadline actual), y debajo los campos **fecha** y
    **alarma** (hora; deshabilitada hasta que hay fecha, con `×` para quitarla). Clicar el icono de cada campo
    abre el selector nativo. "Clear" junto al título quita deadline + alarma (cambiar la fecha
    conserva la alarma).
  - Pie: **Clear all** (quita todo; solo si hay algo) y **Done**. `Esc`, `Enter` en un campo o
    *Done* cierran y devuelven el foco al texto; un clic fuera cierra sin moverlo. `Tab` no sale del
    menú. Se coloca alineado a la derecha del botón, debajo (o encima si no cabe) y nunca se sale de
    la ventana (en un sticky pequeño hace scroll, la importancia queda en solo puntos y fecha/alarma
    se apilan); sigue al botón si se hace scroll.
- Las **tarjetas kanban** mantienen sus dos triggers propios (fecha y bandera) con pickers separados.
- **Reordenar arrastrando:** en hover aparece un asa **⋮⋮** a la izquierda de la casilla (en el
  margen, sin desplazar el texto; también en stickies y en Readable). Se arrastra desde el asa (no
  desde el texto) como una tarjeta del kanban: copia flotante (una tarjeta ajustada a la tarea, con sus
  etiquetas justo tras el texto), la tarea original atenuada y una
  línea de acento donde caerá; cerca del borde el editor hace scroll; `Esc` cancela. La tarea viaja
  **con sus subtareas** y puede soltarse entre cualquier par de tareas, a cualquier nivel, también
  en otra lista de tareas de la sección (en la mitad inferior de una tarea con subtareas → primera
  subtarea; tras la última de una sublista con el puntero más a la izquierda → sale al nivel del
  padre). Nunca dentro de una lista de viñetas/numerada ni dentro de sí misma. Un `Ctrl+Z` deshace.
- **`Alt+↑` / `Alt+↓`** (⌥ en macOS) mueven el ítem donde está el cursor (tarea, viñeta o numerado,
  con sus subítems) por encima/debajo de su hermano.
- **Marcar un padre marca sus subtareas:** al marcar con la casilla (o con *Mark as done* del agente)
  una tarea que tiene subtareas, se marcan también todas las tareas anidadas, a cualquier profundidad
  (también las que cuelgan de una sublista de viñetas); una subtarea con agente sigue la misma regla
  que si se marcara a mano (ver «Tareas con agentes»: en cola → sale de la cola; para revisar,
  fallida, interrumpida o sin señal → hecha) y una en la que **un agente sigue trabajando** (en curso,
  te necesita) **no se marca**, ni lo que cuelga de ella (es el detalle de su encargo). Desmarcar el
  padre **no** desmarca las subtareas. Todo en una transacción: un `Ctrl+Z` lo deshace entero.
- **Tareas marcadas al final** (Settings → Editor → *Move checked items to the bottom*, desactivado
  por defecto, sincronizado): al marcar una tarea con la casilla, se ve el check un instante y baja
  deslizándose al final de su lista (una subtarea, dentro de su sublista; un padre, con sus hijos).
  Al desmarcarla vuelve justo encima de las marcadas. Un `Ctrl+Z` deshace marcado + movimiento. No
  reordena listas al abrir la nota. Sin animación con "reducir movimiento" del sistema. A mano: menú
  `/` → **Move checked to bottom** dentro de cualquier lista de tareas (también en notas vinculadas).
- En **modo texto** nada de esto aplica (el markdown se edita tal cual).

### Menú de botón derecho sobre texto
- En el editor (modo markdown y modo texto), las stickies, las ventanas de sección y cualquier campo de texto: con
  selección, **Cortar, Copiar, Pegar**; sin ella, **Pegar, Copiar todo**; y **Seleccionar todo**. Sobre un enlace, copiar su
  dirección; sobre una imagen, copiarla como imagen. Pegar hace lo mismo que `Ctrl+V` y se deshace igual.
- En solo lectura solo copia; en las respuestas del chat, la selección o la respuesta entera. Contraseñas: nunca se copian.
- En una celda de tabla, Cortar/Copiar/Pegar encabezan el menú de la celda. También con la tecla de menú o `Shift+F10`;
  `↑`/`↓`, `Enter` y `Esc`.

### Imágenes
- Drag & drop o paste desde el portapapeles.
- Redimensionables arrastrando los bordes.
- Se guardan como base64 inline en el `.md`.
- **Copiar para otra app:** con una imagen seleccionada (clic en ella), `Ctrl+C`/`Ctrl+X` la copia también
  como imagen, así que se pega en WhatsApp, Word, Paint…; pegada en NoteFlow sigue siendo el mismo nodo (con
  su ancho). En notas vinculadas o con imágenes de una web, usar clic derecho → «Copy image».

### Bloques de código
- Aspecto limpio: borde fino uniforme, mismo fondo que el editor y poco relleno alrededor del código.
  El código se ve 1px más grande que el código inline.
- Dos botones redondeados que **solo aparecen al pasar el ratón** por el bloque, flotando
  sobre el borde superior del bloque (lo tapan): **Copy** a la derecha y el **selector de lenguaje** a la izquierda.
- **Lenguaje autodetectado:** un bloque sin lenguaje se resalta con el que se detecta en su texto, y
  el selector lo muestra como «Python · auto». La detección es conservadora: si el texto no parece
  claramente código (una lista, una frase, un log), se queda en «Plain text» sin colores. No escribe
  nada en la nota (el fence sigue sin lenguaje).
- **Selector de lenguaje**: muestra el lenguaje actual. Al pulsarlo abre un desplegable con un
  buscador, **"Auto-detect"** (sin lenguaje; a la derecha, atenuado, el que detecta), **"Plain text"**
  (desactiva el resaltado y la detección; se guarda como ```` ```plaintext ````) y la lista de lenguajes
  soportados. El buscador filtra también "Auto-detect" y "Plain text" (por su nombre en el idioma de la
  app o en inglés: `plain`, `auto`); "No languages" solo sale si no queda nada. Cada opción ocupa una
  línea (un nombre de lenguaje detectado muy largo se corta con «…»). Los botones siguen visibles
  mientras el desplegable está abierto. Se cierra al hacer click fuera o con Escape.
- Syntax highlighting con Lowlight.

### Relacionar secciones (slash command `/`)
- Mientras escribes en el editor en **modo markdown**, teclea `/` → aparece un **menú de comandos** con
  **"Link section"**. Al elegirlo se abre un **buscador** de todas las secciones (de cualquier nota
  o grupo); filtra por nombre de sección o título de nota. Al elegir una, se inserta una **pill**
  (chip con icono de enlace + nombre de la sección) en el punto donde estabas escribiendo.
- **Click** en la pill → navega a la sección destino (misma nota u otra). **Hover** → muestra el
  mismo preview del contenido que en el resto de la app. La pill muestra el nombre **en vivo** (si
  renombras la sección destino, se actualiza); si la sección destino se borra, la pill queda en
  estado **"roto"** (atenuada, tachada, sin navegar).
- Estas relaciones también aparecen como **aristas en la Vista Cerebro**, conectando las dos
  secciones — y **funcionan aunque la IA/embeddings esté desactivada** (no dependen del modelo).
- La relación se guarda **dentro del texto** de la sección (es un enlace markdown), así que
  sincroniza, sobrevive export/import y en **modo texto** se ve como `[Nombre](noteflow://…)`. El
  slash command solo está en modo markdown; el buscador excluye notas cifradas/archivadas/temporales.

### Tablero kanban dentro de la nota
- En el editor en **modo markdown**, `/kanban` (o `/board`, en cualquier idioma) o el botón **kanban** de la
  toolbar (justo tras el de tabla) insertan un tablero con tres
  columnas: **To do / In progress / Done** (en español *Por hacer / En curso / Hecho*). Puede haber
  varios por sección. En **modo texto** se ve tal cual es en disco: markdown plano entre
  `<!-- kanban done="Done" -->` y `<!-- /kanban -->` (columnas = `- Nombre`, tarjetas = tareas
  indentadas `  - [ ] …` con sus 📅⏰🔺), así sincroniza y lo leen el CLI/móvil/otros editores.
- **Ocupa todo el ancho** del editor (no respeta la columna *Readable*); si las columnas no caben,
  el tablero hace **scroll horizontal** propio (la barra solo se ve con el ratón encima del tablero o
  durante un arrastre; su hueco queda reservado). Columnas de ancho fijo, con **contador** de tarjetas.
- **Tarjetas:** checkbox, texto con formato (negrita, links, resaltado, pills de "Link section" —
  clic navega), y la misma fecha (+ alarma) e importancia que las tareas
  (con sus pickers; al pasar el ratón aparecen los iconos de bandera/calendario y un menú `⋯` con
  *Edit text* / *Delete card*). Clic en el texto → edición en línea (Enter guarda, Esc cancela); si
  escribes `📅2026-10-12` o `🔺high` en el texto se convierten en chips. Las sub-viñetas que tuviera
  la tarjeta en el markdown se conservan (chip "≡ n" con tooltip; se editan en modo texto).
- **+ Add card** al pie de cada columna (Enter añade y deja el campo listo para la siguiente;
  Esc cierra) y **+ Add column** al final del tablero.
- **Columnas:** clic en el título para renombrar; menú `⋯` con *Rename*, *Mark as done column* /
  *Unset done column* y *Delete column* (si tiene tarjetas pide un segundo clic de confirmación).
- **Columna "done"** (la de Hecho, marcada con ✓ verde): arrastrar una tarjeta **a** ella la marca
  como hecha y sacarla la desmarca; marcar el checkbox de una tarjeta la **mueve al final** de la
  columna done; desmarcarla estando en done la devuelve al final de la primera columna. Sin columna
  done, el checkbox solo marca/desmarca.
- **Drag & drop** de tarjetas (dentro de una columna o entre columnas) y de columnas (arrastrando su
  cabecera), con una línea de color que indica dónde caerá; cerca de los bordes el tablero y la nota
  se desplazan solos. `Esc` cancela el arrastre.
- Cabecera discreta "KANBAN · n columns · n cards": clic → selecciona el tablero (`Backspace`/`Delete`
  lo borra). Al pasar el ratón: **Convert to task list** (todas las tarjetas a una lista de tareas) y
  **Delete board**. Dentro de una lista de tareas, el menú `/` ofrece **Convert task list to board**
  (las tareas pasan a la primera columna); ahí el botón kanban de la toolbar hace lo mismo en vez de
  insertar un tablero nuevo (su tooltip pasa a *Convert task list to board*). Todo se deshace con `Ctrl+Z`.
- La búsqueda en la nota (`Ctrl+F`) también encuentra y resalta texto dentro de las tarjetas y los
  títulos de columna. Los previews de sección (hover, vistas de grupo/nota) y el chat de IA lo
  muestran como un mini tablero de solo lectura.

### Fragmentos (Snippets) — botón del toolbar y menú `/`
Texto reutilizable que se inserta en el cursor con un clic, con fecha/hora del momento.
- **Botón partido** en la toolbar (icono de sello, tras el kanban): el clic principal inserta el
  **fragmento por defecto** (tooltip *Insert snippet: <nombre>*); el chevron abre la lista de todos
  (nombre + vista previa de una línea, ya con la fecha de ahora) y al final **Configure snippets…**.
  Sin fragmentos, el clic principal abre directamente la configuración. El editor no pierde la
  selección (lo seleccionado se sustituye). Solo en Modo markdown (en Modo texto no hay toolbar).
- **También con `/`**: el menú de comandos lista los fragmentos tras los comandos integrados, bajo el
  encabezado *Snippets* y con el icono de sello, con su vista previa de una línea. Se filtran
  escribiendo parte del nombre (`/diar…`), y `/snippet` o `/fragmento` los muestra todos en cualquier
  idioma. Funciona aunque el botón esté oculto del toolbar; los fragmentos vacíos no aparecen. Solo en
  Modo markdown, como el resto de `/` (en Modo texto `/` es un carácter más).
- Se inserta como **markdown**: encabezados, listas y checkboxes se renderizan; un fragmento de una
  línea sin sintaxis de bloque entra inline en el texto. En un bloque de código entra literal.
- **Modal "Snippets"** (ventana dentro de la app, Escape cierra, autoguardado): lista a la izquierda
  (`+` nuevo, estrella = por defecto, ↑/↓ reordenar, papelera = borrar con confirmación en la propia fila) y
  editor del seleccionado: nombre + contenido (textarea markdown).
  - **Insert date / time**: formatos predefinidos (`DD-MM-YYYY`, `DD/MM/YY`, `YYYY-MM-DD`, fecha larga
    con nombre del día y del mes, `ddd DD-MM-YY`, `D MMM YYYY`, `HH:mm`, `hh:mm A`, `DD-MM-YYYY HH:mm`,
    `YYYY-MM-DD HH:mm:ss`) o **formato personalizado** libre, con el **resultado en vivo**; *Insert
    into snippet* mete la variable en la posición del cursor del contenido. Leyenda de tokens
    (desplegable *Tokens*) y aviso: **el mes es `MM`, `mm` son minutos**.
  - **Preview** del fragmento completo expandido con la fecha actual.
  - **Suggestions** con *Add*: Today's date, Date and time, Journal entry (`## <fecha larga>` + línea
    vacía), Meeting (encabezado con fecha + Attendees / Notes / Action items con `- [ ]`), Divider
    with time (`---` + hora en negrita), Signature. Se añaden en el idioma de la UI como fragmento
    editable. La lista empieza vacía (sin siembra), con las sugerencias a la vista.
- **Variables:** `{date}` (`DD-MM-YYYY`), `{time}` (`HH:mm`), `{datetime}` (`DD-MM-YYYY HH:mm`), o con
  formato `{date:dddd, D [de] MMMM}`; `date`/`time`/`datetime` son el mismo instante (el del clic).
  Tokens estilo moment: `YYYY YY MMMM MMM MM M DD D dddd ddd HH H hh h mm m ss s A a`, `[texto]` literal.
  Los nombres de día y mes van en el idioma de la UI (español en minúscula). Otras `{…}` se dejan tal cual.
- Se guardan en `snippets.json` del dir de notas → se **sincronizan** (GitHub y NoteFlow Cloud; Cloud
  los fusiona por id entre dispositivos).

### Búsqueda dentro de la nota
- `Ctrl+F` (con el editor enfocado) → barra de "Find in note" que resalta coincidencias (también
  dentro de los tableros kanban).
- `Enter`/`Shift+Enter` (o las flechas de la barra) saltan al siguiente/anterior; el match activo
  queda **centrado verticalmente** en el editor (también al escribir la consulta).
- Funciona en ambos modos (markdown y texto).

### Tamaño de fuente
- `Ctrl++` aumentar · `Ctrl+-` disminuir · `Ctrl+0` reset.
- También desde Settings → Editor (fuente y tamaño).

### Ancho del contenido (Full / Readable)
- Settings → Editor → **Content width**: alterna entre `Full` (el contenido ocupa todo el ancho del
  área del editor) y `Readable` (**por defecto** si no hay nada guardado: columna de lectura centrada
  de ~72 caracteres, estilo Obsidian/iA Writer; `editorSettingsStore.ts`).
- En modo `Readable` se centran los bloques de texto (párrafos, headings, listas, citas,
  separadores) **y los bloques de código**; las **tablas** empiezan en el borde izquierdo de la
  columna y, si su contenido es más ancho, crecen centradas sobre ella hasta el ancho del editor
  y, si aun así no caben, hacen scroll horizontal; los **tableros kanban** van más allá y ocupan el
  editor de borde a borde. Las **imágenes** viven en la columna:
  mientras caben (sin redimensionar, o redimensionadas hasta el ancho de la columna) quedan
  alineadas a la izquierda de la columna, como en `Full`; si el usuario las **agranda más allá de
  la columna** con el tirador, **rompen los márgenes**, creciendo centradas sobre la columna (media
  por cada lado) hasta ocupar **todo el ancho de la nota**. El tirador sigue al cursor en ambos
  tramos y no deja guardar un ancho mayor que el que se puede mostrar. Solo las imágenes de un
  párrafo o encabezado de primer nivel (también dentro de un enlace o negrita; no las de listas, citas o tablas). El ancho de columna se deriva del tamaño de fuente base del cuerpo (no del de
  cada elemento), así los headings comparten la misma columna. Aplica a ambos modos (markdown y
  texto); no afecta a los stickies.
- En `Readable`, las acciones de cada tarea (el botón de importancia + deadline con sus chips) se sacan al margen
  derecho, fuera de la columna, cuando el editor mide ≥ 58em (container query en `src/index.css`).
  Si el bloque no cabe en el margen (badge con fecha + alarma), se desplaza hacia la izquierda
  solapando el final de la columna en vez de provocar scroll horizontal; el contenedor de scroll
  del editor es además `overflow-x: hidden` (tablas y código tienen su propio scroll interno).
  Con el índice visible, el borde derecho de esas acciones se acota además contra las rayitas del
  índice (se desplazan a la izquierda antes de llegar a ellas).
- Preferencia en `editorSettingsStore` junto a fuente/tamaño, **sincronizada** en `ui-settings.json`
  (`localStorage` `noteflow-readable-width` queda solo como dual-write legacy/seed).

### Progreso de las checklists (riel en el margen)
- Con ancho **Readable**, cada checklist de 2 o más tareas lleva a su **izquierda**, en el margen, un
  **riel** vertical fino que va de la primera a la última tarea. El tramo hecho se rellena desde arriba
  en el verde de las casillas, con un remate circular y una etiqueta pequeña («3/8», «✓» al 100 %) que
  baja con el avance. Cuenta también las subtareas; un párrafo o heading entre medias empieza otro bloque.
- Al pasar el ratón: «3 de 8 tareas hechas · 38 %» o «lista completa», en el margen a la izquierda
  del riel (nunca encima del texto; si el margen es estrecho, en dos líneas). Al completar la lista hace un
  pequeño rebote (sin animaciones si el sistema pide reducir movimiento).
- Solo si cabe en el margen (deja sitio al asa de arrastre): si la ventana es estrecha, la fuente grande
  o el índice quita sitio, se esconde. Nunca mueve el texto. No sale en notas flotantes, vistas previas
  ni el chat de IA.
- Ajustes → Editor → **Checklist progress** (activado por defecto, sincronizado). Con ancho `Full` el
  interruptor queda deshabilitado («solo con Readable»), atenuado pero mostrando su valor guardado
  (no se pinta apagado: parecería que Full lo ha desactivado).

### Índice flotante (table of contents)
- En el borde derecho del editor hay un **indicador discreto**: una rayita corta por encabezado
  (H1 más larga, H3 más corta), con la del encabezado en el que estás más marcada. Solo aparece si la
  sección tiene encabezados (H1–H3, los vacíos se ignoran).
- **Al pasar el ratón** (o al llegar con Tab) se despliega el **panel del índice**, superpuesto al
  texto, con los títulos sangrados por nivel y con jerarquía tipográfica (H1 > H2 > H3). El
  encabezado activo va en **negrita**. Se recoge al sacar el ratón (Escape devuelve el foco al editor).
- **Click en una entrada** → scroll suave hasta ese encabezado (sin mover el caret); el panel sigue
  abierto mientras el ratón esté encima. Se actualiza en vivo al escribir; títulos largos con elipsis
  (tooltip con el texto completo). Con muchísimos encabezados las rayitas se compactan (máx. 40,
  priorizando H1/H2).
- El editor solo reserva el hueco de las rayitas, así que en reposo nunca tapa el texto. En editores
  muy estrechos (< 420 px, p. ej. paneles divididos muy estrechos) se oculta.
- Sale en el editor principal, en cada panel del split y en la ventana de sección; **no** en stickies
  ni en modo texto.
- Settings → Editor → **Table of contents** (switch, activado por defecto); se sincroniza con el resto
  de ajustes del editor.

### Qué abre el clic en una nota (Editor / Note overview)
- Settings → Editor → **Clicking a note opens**: selector `Editor / Note overview` (por defecto
  `Editor`, el comportamiento de siempre). Con `Note overview`, pulsar en la barra lateral una nota con
  **más de una sección** abre su [vista de nota](#vista-de-nota-note-overview) en vez del editor.
- Aplica al clic en la fila de la nota del sidebar, en el peek de un grupo y a `Intro` sobre un
  resultado de búsqueda. **No** cambia: el clic en una celda/pestaña de sección (va a esa sección en el
  editor), `Ctrl/Cmd+clic` (abre la nota al lado en el editor), las notas de una sola sección ni las
  cifradas bloqueadas (siempre al editor).
- Se sincroniza con el resto de ajustes del editor.

---
