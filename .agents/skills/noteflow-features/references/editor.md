# Editor de contenido

- [Escribir y dar formato](#escribir-y-dar-formato)
- [Tareas con deadline, alarma e importancia](#tareas-con-deadline-alarma-e-importancia)
- [Bloques especiales](#bloques-especiales)
- [Lectura y navegación](#lectura-y-navegación)

El detalle técnico del editor vive en `.agents/context/editor/` (marcas y round-trip markdown en
`markdown.md`, tareas en `tasks.md`, mapa de secciones e índice en `sections.md`, edición general en
`editing.md`).

## Escribir y dar formato

### Dos modos de sección (solo hay dos)

Terminología de UI (EN/ES): **Markdown mode / Modo markdown** y **Text mode / Modo texto**. No usar
"raw", "crudo", "rich text", "enriquecido" ni "WYSIWYG" en textos de usuario.

- **Modo markdown** (`isRawMode: false`, por defecto en la app y en el CLI): el editor **renderiza** el
  markdown (títulos, listas, casillas, tablas…) con toolbar.
- **Modo texto** (`isRawMode: true`; en el CLI, `--raw`): área de texto plana, el contenido se ve **tal
  cual** (un `# Título` se ve con la almohadilla).
- En ambos modos el `.md` de la sección guarda markdown. Se alterna con `Ctrl+M` o el icono de la
  toolbar.
- **Deshacer/rehacer** (`Ctrl+Z` / `Ctrl+Y` o `Ctrl+Shift+Z`): cada sección tiene **su propio
  historial**, que se conserva al cambiar de sección, nota o vista y volver (hasta unas 30 secciones
  recientes); se descarta si la sección cambió por fuera entretanto (sync, CLI, IA, otra ventana) y al
  bloquear o cifrar la nota.

### Barra de formato (plegada o siempre visible)

Ajustes → Editor → **Formatting toolbar**: `Always visible` (por defecto) o `Folded`. Es **de cada
dispositivo** (no se sincroniza) y la **chincheta** de la propia barra cambia el mismo ajuste. Solo en Modo
markdown y en un editor que se puede editar; no en la sticky ni en el panel de la vista de contenido.

- **Siempre visible:** una fila bajo el título y la fecha; el texto empieza debajo. Al bajar, el título y
  la fecha se van con el texto y la fila se queda arriba como una **píldora flotante** centrada (fondo,
  borde y sombra) que el texto pasa por debajo; la transición sigue al scroll y se deshace al volver
  arriba. Flotando va siempre en su forma compacta: los tipos de línea se recogen en una celda con
  desplegable a la vez que el título se va, y se despliegan al volver arriba. Si
  en la misma línea flota la barra de tareas con agentes, son dos píldoras separadas: la de formato se
  aparta a la izquierda y solo si ni así cabe se desliza de lado. Cuatro
  grupos de celdas solo con icono (nombre en el tooltip), sin franja de lado a lado ni divisor: **tipo de
  línea** (texto, títulos 1–3, lista, numerada, tareas, cita, código), **formato** (negrita, cursiva,
  subrayado, tachado, resaltado, código, enlace), **insertar** (tabla, kanban, dibujo, fragmentos) y, sin
  fondo, deshacer, rehacer, ajustes del editor (engranaje, solo en la ventana principal) y la chincheta,
  que la pliega. Celdas más oscuras que el editor; lo seleccionado se ilumina como en la barra de siempre.
  En ancho estrecho el tipo de línea se resume en una celda con el tipo actual y un desplegable, y la fila
  se desliza de lado con los bordes difuminados.
- **Plegada:** no hay barra. En el margen izquierdo, a la altura de la línea del cursor, una **etiqueta**
  dice qué es esa línea (¶, H1, •, 1., ☐, ❝, </>…) con una línea fina de color en su borde derecho
  (con el tema por defecto, títulos ámbar, listas y tareas verde, código azul, texto gris). Al pasar el ratón o hacer clic se abre
  una **ficha**: a la izquierda, los tipos de línea con su nombre para convertirla; a la derecha, formato,
  insertar y la fila callada (la chincheta la fija). Se abre debajo de la etiqueta, encima si no cabe o al
  lado; se cierra al salir con el ratón, con Esc o con un clic fuera. No quita el foco al texto ni lo
  desplaza.
- Pulsar el tipo de línea actual la devuelve a texto (salvo «Texto», que ya lo es).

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
| Fórmula en el texto | `$x^2$` (LaTeX) | escribirla · `/math` |
| Fórmula en bloque | `$$` … `$$` | `$$` + Enter · `/math` |
| Cita / Blockquote | `> texto` | Toolbar |
| Tabla | Pipe-table GFM (`\| a \| b \|` + `\|---\|---\|`) | `/table` · Toolbar |
| Link | `[texto](url)` | Toolbar |
| Imagen | `![alt](src)` | Drag & drop / Paste |
| Separador | `---` | — |

### Listas (comportamiento al editar y al guardar)

- Tareas, viñetas y numeradas seguidas son **listas distintas** (no se mezclan) y no aparece ninguna
  línea en blanco fantasma entre ellas al reabrir.
- Un ítem solo contiene **su texto y sublistas** (lo que markdown sabe guardar): un bloque de código,
  heading, cita, tabla o separador insertado o pegado en un ítem se coloca fuera de la lista,
  partiéndola; `> `, ```` ``` ```` o `# ` escritos en la segunda línea de un ítem quedan como texto. Por
  lo mismo, dentro de un ítem el botón **Cita** no hace nada y **Heading** / **Bloque de código** sacan
  la línea fuera de la lista.
- En un **heading**, `Shift+Enter` lo parte como `Enter` (un heading markdown es una sola línea).
- **Backspace** al inicio de un ítem lo une al anterior como segunda línea; si el anterior tiene
  subítems, lo anida **detrás** de ellos.
- Limitación del formato: una **línea en blanco** dentro de un ítem o párrafo (dos `Shift+Enter`
  seguidos con texto detrás) se guarda igual que dos bloques y al reabrir se parte en dos. Lista
  completa de ambigüedades del formato: `.agents/context/editor/markdown.md`.

### Fórmulas (LaTeX)

- Se escriben como en Obsidian y GitHub: al teclear el `$` que cierra `$x^2$` se ve la fórmula. `$$` y
  **Enter** en una línea vacía abre un bloque centrado. `/math`, `/latex`, `/fórmula`… hace lo uno o lo
  otro según la línea. Sin botón en la barra.
- Los precios y el código no se convierten: `$5 y $10` o `$HOME/$USER` quedan como texto. **Backspace** justo
  después de que se convierta la devuelve a texto.
- **Clic** en una fórmula (o Enter con ella seleccionada) abre debajo un campo pequeño con su LaTeX; la de la
  nota cambia mientras se escribe. Inline, Enter cierra y sigue detrás; en un bloque, Enter es un salto y
  **Ctrl+Enter** baja a la línea siguiente. Esc, o un clic fuera, cierra y conserva; vacía, se borra.
- Si el LaTeX tiene un error se ve la fuente con un subrayado punteado rojo, y el motivo al pasar el puntero o
  bajo el campo. Incluye química (`\ce{H2O}`).
- Pegar texto con `$…$`, o una fórmula de una web o de ChatGPT, la conserva; también `\(…\)` y `\[…\]` cuando
  está claro que es LaTeX, y los `$…$` y `$$…$$` que una respuesta con negritas (la de Claude) trae como
  texto. Copiar da la fuente.
- Se ven igual en listas, tablas, citas, títulos, tarjetas de kanban, previews, informes y el chat de IA. La
  búsqueda en la nota mira su LaTeX. Las notas publicadas en la web muestran la fuente.

### Autocierre de paréntesis (modo markdown)

- Escribir `(` inserta `()` con el cursor en medio; con texto seleccionado (en un mismo párrafo) lo
  envuelve y mantiene la selección.
- No autocierra si justo a la derecha hay una letra o un dígito (escribir delante de una palabra).
- `)` delante de un `)` autoinsertado lo salta; `Backspace` en un par vacío autoinsertado borra los dos.
  Los `)` escritos a mano no se saltan ni se borran.
- Funciona también en código. Un solo `Ctrl+Z` deshace el par.

### Autocompletado con IA (modo markdown, Beta)

- **Solo con plan NoteFlow AI** (sea cual sea el proveedor del chat) y **apagado por defecto**: Ajustes
  → IA → "Your notes and AI" → **Autocomplete**; sin plan, el interruptor sale deshabilitado con
  "Requires an active NoteFlow AI plan". Ajuste **de este dispositivo**, aplica al momento.
- Privacidad: activado, se envía a NoteFlow AI el texto cercano al cursor y el **título de la nota y
  los nombres de sus secciones** (para que la sugerencia sepa de qué va la nota); el nombre de una
  sección oculta a la IA no se envía.
- Tras una pausa breve al teclear con el cursor al **final de un párrafo** (también en un ítem de
  lista), aparece como **texto fantasma** el **resto de la frase en curso** (nunca empieza otra; con un
  tope de unas 40 palabras), pintándose según llega. **Tras cerrar una frase** (`.`, `…`, `?`, `!`) no
  se sugiere nada.
- **Tab** la acepta (un `Ctrl+Z` la deshace); **Esc**, cualquier otra edición o mover el cursor la
  descartan. Si tecleas justo lo que la sugerencia empieza diciendo, se conserva el resto. Tras aceptar
  no llega otra hasta que vuelves a teclear.
- Sin sugerencia visible, Tab hace lo de siempre en listas, tareas, tablas y código. Con el
  autocompletado activo, **Tab no sale del editor desde un párrafo** (no hace nada), para no escribir
  fuera al pulsarlo justo cuando la sugerencia desaparece; **Shift+Tab sí** sale.
- **Nunca** se usa en notas cifradas, secciones ocultas a la IA, notas vinculadas, código, tablas, con
  texto seleccionado, con el menú `/` abierto, en Modo texto ni con menos de unos 20 caracteres
  escritos.
- Gasta de la asignación mensual de NoteFlow AI con un **techo propio (30 %)**: la fila del ajuste
  muestra el porcentaje usado de ese techo y el día en que se renueva. Al agotarlo, las sugerencias
  dejan de aparecer **sin avisos en el editor**; la fila dice "Suggestions resume on <fecha>".
- Limitación conocida: si una sugerencia empezara de verdad por `+` o `_`, ese primer carácter puede
  perderse (se usa internamente como marcador de "pegado a la palabra" / "palabra nueva").

### Menú de botón derecho sobre texto

- En el editor (ambos modos), las stickies, las ventanas de sección y cualquier campo de texto: con
  selección, **Cortar, Copiar, Pegar**; sin ella, **Pegar, Copiar todo**; y **Seleccionar todo**. Sobre
  un enlace, copiar su dirección; sobre una imagen, copiarla como imagen. Pegar hace lo mismo que
  `Ctrl+V` y se deshace igual.
- En solo lectura solo copia; en las respuestas del chat, la selección o la respuesta entera. Las
  contraseñas nunca se copian.
- En una celda de tabla, Cortar/Copiar/Pegar encabezan el menú de la celda. También con la tecla de menú
  o `Shift+F10`; `↑`/`↓`, `Enter` y `Esc`.
- Sobre una palabra marcada, el menú empieza por **una sola sugerencia**, la más parecida a lo escrito
  (o «Sin sugerencias»), e **Ignorar corrección** (la palabra deja de marcarse en todas partes y se
  recuerda). Elegir la sugerencia la sustituye conservando el formato; `Ctrl+Z` la deshace. En una celda
  de tabla van delante del menú de la celda, salvo con varias celdas seleccionadas.

### Corrector ortográfico

- El del sistema (Chromium), activado por defecto: marca con un punteado rojo discreto en el modo
  markdown y en los campos de texto; nunca en el modo texto, el código, los enlaces, las URLs, los
  correos, el texto tachado ni las tareas hechas.
- **No marca nombres ni código:** palabras con mayúscula interna o todo en mayúsculas (GitHub, MCP), con
  dígitos o guion bajo, rutas y dominios (`r/unixporn`, `daily.dev`), una palabra Capitalizada a media
  frase (un nombre propio), ni una lista integrada de vocabulario técnico en cualquier posición
  («NoteFlow», «GitHub», «prompt», «skill», «commitear»…). La primera palabra de una frase sí se corrige.
- **No llena de rojo otro idioma:** un párrafo claramente escrito en un idioma sin diccionario activo no
  se subraya (los cortos siguen a la sección); en la duda, sí. En macOS el sistema detecta el idioma solo.
- Ajustes → Editor → **Spell check** (de cada equipo): interruptor y **Dictionaries**: `Automatic` (idioma
  de la app y del sistema, más siempre inglés) o `Choose` (hasta 5 entre los que ofrece el sistema, tal
  cual). En macOS no hay lista.

### Imágenes

- Drag & drop o pegar desde el portapapeles; redimensionables arrastrando los bordes. Se guardan como
  base64 inline en el `.md`.
- **Copiar para otra app:** con una imagen seleccionada, `Ctrl+C`/`Ctrl+X` la copia también como imagen
  (se pega en WhatsApp, Word, Paint…); pegada en NoteFlow sigue siendo el mismo nodo, con su ancho. En
  notas vinculadas o con imágenes de una web, clic derecho → «Copy image».

### Bloques de código

- Aspecto limpio, con el mismo fondo que el editor. Dos botones que **solo aparecen al pasar el ratón**,
  flotando sobre el borde superior: **Copy** a la derecha y el **selector de lenguaje** a la izquierda.
- **Lenguaje autodetectado:** un bloque sin lenguaje se resalta con el que se detecta en su texto
  («Python · auto» en el selector). La detección es conservadora: si el texto no parece claramente
  código (una lista, una frase, un log), se queda en «Plain text» sin colores. **No escribe nada en la
  nota** (el fence sigue sin lenguaje).
- **Selector de lenguaje:** buscador, **"Auto-detect"** (sin lenguaje; a la derecha, el detectado),
  **"Plain text"** (desactiva resaltado y detección; se guarda como ```` ```plaintext ````) y la lista de
  lenguajes. El buscador encuentra también "Auto-detect" y "Plain text" por su nombre en el idioma de la
  app o en inglés. Se cierra con clic fuera o `Esc`.

---

## Tareas con deadline, alarma e importancia

Los ítems de lista de tareas (`- [ ]`) tienen soporte extendido. En **Modo texto** nada de esto aplica
(el markdown se edita tal cual). Detalle técnico: `.agents/context/editor/tasks.md`.

### Escribir tareas

- `[ ] ` (o `[x] `) al principio de un párrafo, de una viñeta o de un ítem numerado lo convierte en
  tarea al momento (solo ese ítem; se une a una lista de tareas contigua). `Backspace` justo después lo
  deshace. Lo que se ve es lo que se guarda.
- **Enter** al principio de una tarea abre una tarea vacía **encima** y todo lo de la tarea (casilla,
  fecha, alarma, importancia y marcador de agente) **sigue al texto**; en medio o al final, la de arriba
  lo conserva y la nueva nace limpia.

### Fecha límite, alarma e importancia

- **Deadline:** a la derecha del texto y **sin pastilla**: icono de calendario + una palabra (*today*,
  *tomorrow*, el día de la semana si falta menos de una semana, o la fecha) y la alarma como campana +
  hora en gris. Color solo cuando la fecha pide algo: **hoy en amarillo**, **vencida en rojo**; el resto
  en gris. La fecha completa va en el tooltip. Junto a una etiqueta de estado de agente se compacta en
  una hoja de calendario mínima.
- **Alarma:** notificación nativa del sistema en ese momento, disparada por el proceso principal
  (funciona con la ventana oculta; incluye las ya vencidas al registrar).
- **Importancia** Low / Medium / High: un **punto de color** sin texto (verde, amarillo, rojo). En disco,
  ` 🔺{low|medium|high}` tras `📅`/`⏰`.

### Botón y menú de tarea

- **Un solo botón por tarea**, a la derecha del texto: vacío es un icono de calendario-reloj que no da
  altura a la fila; con valores muestra **siempre** el punto de importancia y la fecha, y clicar en ellos
  abre el mismo menú.
- **Cuándo se ven los botones vacíos** (fecha y robot): mientras el puntero está a la **altura de las
  líneas propias** de la tarea, en **todo el ancho del editor**; las subtareas tienen su propia franja y
  solo se enciende la más interior. También con su menú o informe abierto y con el foco del teclado.
  Igual en Full, Readable, split, ventana de sección y stickies. Con la franja activa aparece una
  **línea vertical fina** entre el texto y los botones. Botones y chips van **centrados en las líneas
  propias** de la tarea, no en la primera.
- **Tarjeta de ayuda** en los botones vacíos (en vez del tooltip nativo): título y una frase (*Date,
  alarm and importance*). Se va al salir, al hacer clic, con `Esc` o al abrirse el menú.
- **Menú de tarea** (popover pequeño): importancia, atajos y "Clear" se aplican **en vivo**; los campos
  de fecha y hora se guardan al salir del campo, con `Enter` o al cerrar el menú, **nunca a medio
  teclear**.
  - **Importance:** fila segmentada `⊘ · Low · Medium · High`; `←/→` la recorren; al abrir, el foco
    está en la opción actual.
  - **Deadline:** atajos **Today / Tomorrow / Next week** (el lunes siguiente; un domingo, el de la
    semana siguiente, para no coincidir con Tomorrow) y los campos **fecha** y **alarma** (deshabilitada
    hasta que hay fecha). "Clear" quita deadline + alarma; cambiar la fecha conserva la alarma.
  - Pie: **Clear all** y **Done**. `Esc`, `Enter` en un campo o *Done* cierran y devuelven el foco al
    texto; un clic fuera cierra sin moverlo. `Tab` no sale del menú. Nunca se sale de la ventana (en una
    sticky pequeña se compacta y hace scroll) y sigue al botón al hacer scroll.
- Las **tarjetas kanban** mantienen sus dos triggers propios (fecha y bandera) con pickers separados.

### Mover tareas

- **Arrastrar:** en hover aparece un asa **⋮⋮** a la izquierda de la casilla, en el margen, sin
  desplazar el texto. Se arrastra desde el asa (no desde el texto), como una tarjeta del kanban; cerca
  del borde el editor hace scroll; `Esc` cancela. La tarea viaja **con sus subtareas** y puede soltarse
  entre cualquier par de tareas, a cualquier nivel, también en otra lista de tareas de la sección. Nunca
  dentro de una lista de viñetas/numerada ni dentro de sí misma. Un `Ctrl+Z` deshace.
- **`Alt+↑` / `Alt+↓`** (⌥ en macOS) mueven el ítem del cursor (tarea, viñeta o numerado, con sus
  subítems) por encima o debajo de su hermano.

### Marcar tareas con subtareas

- Marcar una tarea con subtareas (con la casilla o con *Mark as done* del agente) marca también todas
  las anidadas, a cualquier profundidad. Una subtarea con agente sigue la misma regla que si se marcara a
  mano (en cola → sale de la cola; para revisar, fallida, interrumpida o sin señal → hecha), y una en la que **un agente sigue trabajando** (en curso, te necesita) **no se marca**, ni lo que
  cuelga de ella (es el detalle de su encargo). Desmarcar el padre **no** desmarca las subtareas. Un
  `Ctrl+Z` lo deshace entero.
- **Tareas marcadas al final** (Settings → Editor → *Move checked items to the bottom*, apagado por
  defecto, sincronizado): al marcar con la casilla, se ve el check un instante y la tarea baja al final
  de su lista (una subtarea, dentro de su sublista; un padre, con sus hijos). Al desmarcarla vuelve
  justo encima de las marcadas. **No reordena listas al abrir la nota.** A mano: menú `/` → **Move
  checked to bottom** dentro de una lista de tareas.

### Tareas con agentes

Encargar una tarea a un agente de IA (marcador 🤖, estados, informe, vista de agentes): producto y UX en
`.agents/context/agent-tasks/product.md`.

---

## Bloques especiales

Tablas y dibujo (Excalidraw/Mermaid) están en [tables-drawing.md](tables-drawing.md).

### Relacionar secciones (slash command `/`)

- En **Modo markdown**, `/` abre el **menú de comandos** con **"Link section"**: un buscador de todas
  las secciones (por nombre de sección o título de nota; excluye notas cifradas, archivadas y temporales)
  inserta un **enlace** con el nombre de la sección donde estabas escribiendo.
- Cada enlace se ve de **dos formas**, que se cambian con el **clic derecho → Ver como**:
  - **Discreto** (por defecto): el nombre como texto normal, subrayado en el color de la pestaña de la
    sección destino y con una flechita volada. **Hover** muestra la previsualización de sección.
  - **Tarjeta**: un bloque con una barra arriba que es el avance de las tareas de la sección (entera si no
    tiene), «Nota › Sección» con el porcentaje, el principio de su contenido y sus estadísticas
    («2/5 tareas · editada ayer»). A mitad de frase corta el párrafo y el texto sigue debajo; si el editor
    es estrecho, se oculta la nota.
- **Clic** navega a la sección. Muestra nombre y color **en vivo** (si renombras la sección, se
  actualiza); si la sección se borra, queda **"rota"** (apagada, tachada, sin navegar; la tarjeta dice que
  ya no existe).
- El menú del clic derecho también tiene **Abrir sección**, **Copiar enlace** (su markdown) y **Quitar
  enlace** (deja el nombre como texto). Cambiar el aspecto se deshace con Ctrl+Z.
- En las vistas previas (vista de nota, hover, tarjetas de kanban…) se ve siempre discreto.
- Estas relaciones son **aristas en la Vista Cerebro** y **funcionan aunque la IA local esté
  desactivada** (no dependen del modelo).
- La relación se guarda **dentro del texto** (un enlace markdown), así que sincroniza, sobrevive a
  export/import y en Modo texto se ve como `[Nombre](noteflow://…)`; la tarjeta añade el título
  `"card"` al enlace.

### Tablero kanban dentro de la nota

- En **Modo markdown**, `/kanban` (o `/board`, en cualquier idioma) o el botón kanban de la toolbar
  insertan un tablero con **To do / In progress / Done** (ES *Por hacer / En curso / Hecho*). Puede haber
  varios por sección.
- **En disco es markdown plano** entre `<!-- kanban done="Done" -->` y `<!-- /kanban -->` (columnas =
  `- Nombre`, tarjetas = tareas indentadas `  - [ ] …` con sus 📅⏰🔺), y así se ve en Modo texto. Motivo:
  que sincronice y lo lean el CLI, el móvil y otros editores.
- **Ocupa todo el ancho** del editor (no respeta *Readable*); si las columnas no caben, el tablero hace
  scroll horizontal propio. Columnas de ancho fijo, con contador.
- **Tarjetas:** casilla, texto con formato (negrita, links, resaltado, enlaces de "Link section") y la
  misma fecha, alarma e importancia que las tareas. Clic en el texto → edición en línea; escribir
  `📅2026-10-12` o `🔺high` lo convierte en chips. Las sub-viñetas de una tarjeta se conservan (chip "≡ n";
  se editan en Modo texto). **+ Add card** al pie de cada columna y **+ Add column** al final.
- **Columnas:** clic en el título para renombrar; menú `⋯` con *Rename*, *Mark as done column* / *Unset
  done column* y *Delete column* (con tarjetas, pide un segundo clic).
- **Columna "done":** arrastrar una tarjeta a ella la marca como hecha y sacarla la desmarca; marcar la
  casilla de una tarjeta la **mueve al final** de la columna done; desmarcarla allí la devuelve al final
  de la primera columna. Sin columna done, la casilla solo marca.
- **Arrastrar** tarjetas (en una columna o entre columnas) y columnas (por su cabecera), con una línea
  de destino y auto-scroll; `Esc` cancela.
- Cabecera discreta "KANBAN · n columns · n cards": clic selecciona el tablero (`Backspace`/`Delete` lo
  borra); en hover, **Convert to task list** y **Delete board**. Dentro de una lista de tareas, el menú
  `/` y el botón kanban ofrecen **Convert task list to board** (las tareas pasan a la primera columna).
  Todo se deshace con `Ctrl+Z`.
- `Ctrl+F` encuentra texto dentro de tarjetas y títulos de columna. Los previews de sección y el chat lo
  muestran como un mini tablero de solo lectura.

### Fragmentos (Snippets) — botón del toolbar y menú `/`

Texto reutilizable que se inserta en el cursor con un clic, con la fecha y hora del momento.

- **Botón partido** en la toolbar: el clic principal inserta el **fragmento por defecto**; el chevron
  abre la lista (nombre + vista previa de una línea con la fecha de ahora) y **Configure snippets…**. Sin
  fragmentos, el clic principal abre la configuración. Lo seleccionado se sustituye.
- **Con `/`:** el menú lista los fragmentos tras los comandos integrados, bajo *Snippets*; se filtran
  por nombre, y `/snippet` o `/fragmento` los muestra todos en cualquier idioma. Funciona aunque el
  botón esté oculto; los vacíos no aparecen.
- Solo en Modo markdown (en Modo texto no hay toolbar y `/` es un carácter más).
- Se inserta como **markdown** (encabezados, listas y casillas se renderizan); un fragmento de una línea
  sin sintaxis de bloque entra en línea con el texto; en un bloque de código entra literal.
- **Modal "Snippets"** (autoguardado): lista (nuevo, estrella = por defecto, reordenar, borrar con
  confirmación en la fila) y editor de nombre + contenido. Ayuda para **insertar fecha/hora** con
  formatos predefinidos o uno libre, con el resultado en vivo y aviso de que **el mes es `MM` y `mm` son
  minutos**; **Preview** del fragmento expandido; y **Suggestions** (fecha de hoy, fecha y hora, entrada
  de diario, reunión, separador con hora, firma) que se añaden en el idioma de la UI. La lista empieza
  vacía, con las sugerencias a la vista.
- **Variables:** `{date}`, `{time}`, `{datetime}` o con formato (`{date:dddd, D [de] MMMM}`, tokens
  estilo moment, `[texto]` literal); todas son el mismo instante (el del clic). Días y meses en el
  idioma de la UI. Otras `{…}` se dejan tal cual.
- Se guardan en `snippets.json` del dir de notas y se **sincronizan** (Cloud los fusiona por id entre
  dispositivos).

---

## Lectura y navegación

### Búsqueda dentro de la nota

`Ctrl+F` (con el editor enfocado) abre "Find in note", que resalta coincidencias (también en los
tableros kanban). `Enter`/`Shift+Enter` saltan entre ellas y el match activo queda **centrado
verticalmente**, también al escribir la consulta. En ambos modos.

### Tamaño de fuente

`Ctrl++` / `Ctrl+-` / `Ctrl+0` (reset), o Settings → Editor (fuente y tamaño).
El **título de la nota** sigue a ese tamaño: mide lo mismo que un título 1 del texto.

### Ancho del contenido (Full / Readable)

- Settings → Editor → **Content width**: `Full` (todo el ancho del editor) o `Readable` (**por
  defecto**: columna de lectura centrada de unos 72 caracteres, estilo Obsidian/iA Writer). Se
  sincroniza en `ui-settings.json`. Aplica a ambos modos; no a las stickies.
- En `Readable` el **título de la nota** y su fila de fecha empiezan donde empieza el texto (el borde
  izquierdo de la columna, también en modo texto); en `Full` quedan en su margen fijo.
- En `Readable` se centran los bloques de texto **y los de código**. Las **tablas** empiezan en el borde
  izquierdo de la columna y, si son más anchas, crecen centradas sobre ella hasta el ancho del editor (y
  luego scroll propio); los **tableros kanban** ocupan el editor de borde a borde.
- Las **imágenes** viven en la columna, alineadas a su izquierda; si el usuario las **agranda más allá**
  con el tirador, **rompen los márgenes** creciendo centradas hasta todo el ancho de la nota. Solo las
  de un párrafo o encabezado de primer nivel (no las de listas, citas o tablas).
- El ancho de la columna sale del tamaño de fuente base del cuerpo, para que los headings compartan la
  misma columna.
- Las acciones de cada tarea se sacan al **margen derecho**, fuera de la columna, cuando hay sitio; si no
  caben, se desplazan hacia la izquierda solapando el final de la columna **en vez de provocar scroll
  horizontal**, y se apartan de las rayitas del índice flotante.

### Progreso de las checklists (riel en el margen)

- Con **Readable**, cada checklist de 2 o más tareas lleva a su izquierda, en el margen, un **riel**
  vertical fino de la primera a la última tarea, que se rellena con lo hecho y lleva una etiqueta
  pequeña («3/8», «✓» al 100 %). Cuenta las subtareas; un párrafo o heading entre medias empieza otro
  bloque.
- En hover: «3 de 8 tareas hechas · 38 %» o «lista completa», en el margen (nunca sobre el texto). Al
  completar la lista, un pequeño rebote (sin animación con reducir movimiento).
- Solo si cabe en el margen: si no, se esconde. **Nunca mueve el texto.** No sale en stickies, vistas
  previas ni el chat.
- Ajustes → Editor → **Checklist progress** (activado por defecto, sincronizado). Con `Full` el
  interruptor queda deshabilitado pero mostrando su valor guardado. Motivo: pintado apagado parecería
  que Full lo ha desactivado.

### Índice flotante (table of contents)

- En el borde derecho del editor, un **indicador discreto**: una rayita por encabezado (H1 más larga,
  H3 más corta) con la del encabezado actual más marcada. Solo si la sección tiene encabezados H1–H3 no
  vacíos.
- **En hover** (o con Tab) se despliega el **panel del índice**, superpuesto al texto, con jerarquía por
  nivel y el encabezado activo en negrita. **Clic** en una entrada hace scroll suave hasta él **sin mover
  el caret**. Se actualiza en vivo; con muchísimos encabezados las rayitas se compactan priorizando
  H1/H2.
- En reposo **nunca tapa el texto** (el editor reserva el hueco de las rayitas); en editores muy
  estrechos se oculta.
- En el editor principal, cada panel del split y la ventana de sección; **no** en stickies ni en Modo
  texto. Settings → Editor → **Table of contents** (activado por defecto, sincronizado).

### Qué abre el clic en una nota (Editor / Note overview)

- Settings → Editor → **Clicking a note opens**: `Editor` (por defecto) o `Note overview`. Con `Note
  overview`, pulsar una nota con **más de una sección** abre su
  [vista de nota](views.md#vista-de-nota-note-overview) en vez del editor.
- Aplica al clic en la fila de la nota del sidebar, en el peek de un grupo y a `Intro` sobre un
  resultado de búsqueda. **No** cambia el clic en una celda o pestaña de sección (va a esa sección en el
  editor), `Ctrl/Cmd+clic` (abre al lado en el editor), las notas de una sola sección ni las cifradas
  bloqueadas (siempre al editor). Se sincroniza con el resto de ajustes del editor.
