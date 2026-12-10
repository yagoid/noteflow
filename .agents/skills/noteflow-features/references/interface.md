# Interfaz: estructura visual, barra lateral, grupos, búsqueda y temas

- [Estructura visual de la app](#estructura-visual-de-la-app)
- [Grupos y carpetas](#grupos-y-carpetas)
- [Búsqueda y filtros](#búsqueda-y-filtros)
- [Menú contextual (right-click en nota del sidebar)](#menú-contextual-right-click-en-nota-del-sidebar)
- [Temas visuales](#temas-visuales)
- [Tags](#tags)

## Estructura visual de la app

```
┌─ TitleBar (34px) ──────────────────────────────────────────────────┐
│  NOTEFLOW  [🧠 brain] [⬇ update] [☁ sync]        [⚙ settings] [─ □ ×] │
├─ Sidebar (180–480px, redimensionable) ──┬─ Editor area ─────────────┤
│  [🔍 Search...      ] [▦] [📌⮜]        │  [Tabs sección] [⚙]        │
│  [     +     ] [new group]              │  Título de nota            │
│  [           ] [temp note]              │  19/03/2026 · 21:00        │
│                                         │  ──────────────────────── │
│  ─────────────────────────────          │  Contenido (editor)        │
│  favorites                              │                            │
│    NOTEFLOW               20:31 ⭐      │   (Ctrl+Click una nota →   │
│  ─────────────────────────────          │    se abre en paralelo)    │
│  ◥ Work (grupo, cabecera fija)   3      │                            │
│  ┆ Meeting               14:30 ⏱        │                            │
│  ┆ ━━━━━━━ ━━ ━━━━━━━━━━━━━━━━━         │                            │
│  ┆ 📁 Backend (carpeta)       2         │                            │
│  ┆   ┃ NOTEFLOW          20:31          │                            │
│  ┆   ┃ [Urgent◥|▓Features▓▓|Ideas◥]     │                            │
│  ◥ Personal · Diario (plegado)   4      │                            │
│  ─ Notas ──────────────────────         │                            │
│    Project: Neural Netw…  19/03         │                            │
│  ─────────────────────────────          │                            │
│  (Y) yagoi · GitHub · notes        ⋯   │                            │
└─────────────────────────────────────────┴────────────────────────────┘
```

`[📌⮜]` = interruptor **fijar / contraer** el sidebar (ver "Sidebar fijado / flotante" abajo).
`◥` = pestaña del grupo (esquina plegada de su color) · `┆` = guía del grupo / de la carpeta · `┃` =
cursor de la nota abierta sobre su guía (ver "Grupos y carpetas" abajo).

### Sidebar fijado / flotante
- **Dos modos.** *Fijado* (por defecto): el sidebar ocupa su ancho en el layout, como siempre.
  *Flotante*: el contenido usa todo el ancho y el sidebar aparece como **panel superpuesto** al
  acercar el ratón al borde izquierdo de la zona de contenido.
- **Interruptor** = el botón junto al buscador (y `Ctrl+'`). Fijado se ve "pulsado"
  (`PanelLeftClose`, tooltip "Collapse sidebar (Ctrl+')"); pulsarlo pasa a flotante. En flotante el
  icono es `PanelLeftOpen` (tooltip "Pin sidebar (Ctrl+')"): se abre el panel con el ratón y se pulsa
  para volver a fijar. **No** hay columna/botón aparte para desplegar. El modo se recuerda entre
  reinicios (ajuste local del dispositivo, no se sincroniza).
- **Mini-vista** (plegado): tira vertical finísima y muy translúcida en el borde izquierdo de la zona
  de contenido, **sin texto**, una marca por fila del sidebar en el mismo orden y respetando
  filtros/archivadas/colapsados: notas = rectangulito con micro-marcas de los colores de sus primeras
  secciones (la activa más marcada), grupos = pastilla de su color (y sus notas debajo con una micro
  línea guía), carpetas = cuadradito contorneado, cabeceras (favorites/groups/notes) = línea fina. Se
  hace más visible al pasar el ratón. Con muchas notas muestra una ventana centrada en la nota activa,
  como un minimapa. El texto del editor deja un pequeño margen izquierdo para no quedar debajo.
- **Panel flotante**: es el sidebar completo (búsqueda, botones, lista, pie), mismo ancho, con borde
  redondeado y sombra; entra deslizando desde la izquierda. Verticalmente ocupa **toda la altura** bajo
  la barra de título (la misma zona que el sidebar fijado), separado un poco de los bordes para que se
  vea flotante. Como en el fijado, la cabecera (búsqueda, botones de nueva nota/grupo) y el pie quedan
  fijos y solo la lista de notas hace scroll. La mini-vista, en cambio, sigue alineada con el texto del
  panel más a la izquierda (bajo pestañas, título y toolbar, o bajo la cabecera del pane en el split, o
  bajo la cabecera de la vista de contenido o la de nota).
- **Abre** al dejar el ratón sobre la mini-vista (~120 ms; no salta si se está seleccionando texto con
  el botón pulsado) o con un click en ella; **cierra** ~200 ms después de salir. Se queda abierto
  mientras haya foco de escritura dentro (búsqueda, renombrar, nuevo grupo/carpeta), un menú
  contextual o modal lanzado desde él, o un arrastre en curso (arrastrar notas al editor → split, a la
  ventana sticky o a otro grupo sigue funcionando). Seleccionar una nota no lo cierra. **Escape** lo
  cierra y devuelve el foco al editor. `Ctrl+Shift+F` lo abre y enfoca la búsqueda.
- La **vista cerebro** (el cerebro a solas) no cambia: su sidebar de notas se muestra/oculta aparte
  (columna de 24 px), nunca flota. La **vista de tareas con agentes**, en cambio, funciona como el
  editor: flotante por defecto (se despliega al pasar el ratón por el borde izquierdo) y el mismo
  interruptor / `Ctrl+'` lo fija o lo vuelve a soltar. Esa elección se recuerda en el dispositivo
  aparte de la del editor; la cabecera y la consola de la vista se apartan de la mini-vista.

### Item de nota del sidebar (mapa plegado)
Cada nota del sidebar muestra título + fecha (con candado si está cifrada y reloj si es temporal) y,
debajo, sus **secciones** en el lenguaje del mapa de secciones del editor:
- **Nota cerrada → línea plegada:** una línea fina con un tramo por sección, del color de la sección y
  tan ancho como larga es la sección (las vacías, un tramo mínimo). Al pasar por la fila, la línea se
  engrosa y se satura un poco (sin mover la lista). Con muchas secciones los tramos se estrechan, nunca
  se salen. Las ocultas a la IA, más tenues. **Click en un tramo → abre la nota en esa sección**
  (Ctrl/Cmd+click, en un panel aparte); el tramo bajo el ratón se resalta y el resto se atenúa.
- **Despliegue:** si dejas el ratón quieto un instante (~0,3 s) en **cualquier parte de la fila** de
  una nota cerrada con 2 o más secciones, aparece **a la derecha de la barra** (alineado con la fila)
  el mapa de esa nota con los nombres, en un panel algo más ancho que la línea (las celdas salen de sus
  tramos). La línea sigue a la vista y, al pasar por una celda del panel, se resalta su tramo y se
  atenúan los demás. Barrer la lista con el ratón no lo abre; con un panel abierto, pasar a otra nota
  lo cambia casi al instante, y al ir en diagonal hacia el panel las filas que cruzas no se lo quedan
  (solo si te paras en una). Se cierra al salir de fila y panel (con un margen para cruzar el hueco),
  al hacer scroll o al teclear. Sus celdas tienen la preview de sección al hover (a la derecha del
  panel, sin taparlo) y el menú de sección con clic derecho; **clic en una celda** abre la nota en esa
  sección: el panel se va y el mapa de la nota se despliega desde su línea, como al abrirla
  (Ctrl/Cmd+clic → esa sección en un panel al lado). Si la ventana no deja sitio a la derecha (o deja
  menos que el ancho de la propia línea, p. ej. barra muy ancha en ventana estrecha), el panel flota encima de la línea, y entonces al hacer clic se convierte en el mapa de la nota sin cortes.
- **Nota abierta → mapa:** la línea se despliega en un bloque de celdas (como las pestañas del editor,
  en pequeño, bajando de fila si no caben): neutras con la esquina doblada del color, la sección abierta
  en sólido y más ancha. Al cambiar de sección o de nota todo se reparte con una animación suave (sin
  animación si el sistema pide reducir el movimiento); la nota que dejas vuelve a su línea. Las celdas
  se pueden recorrer con Tab y abrir con Enter/Espacio. **Máximo 2 filas** (el editor, 3): con muchas
  secciones, las que no caben se agrupan en una celda **`+N`** (la sección abierta siempre se ve);
  pulsarla despliega todas y aparece una celda con una flecha hacia arriba para volver a plegar. Ni una
  ni otra abren la nota (con teclado, el foco pasa a la que aparece). Al cambiar a otra nota, el mapa
  vuelve a plegado. Si una búsqueda coincide con secciones de la nota, se ven todas (ninguna coincidencia
  queda escondida); en el despliegue flotante también se ven siempre todas.
- **Clic en la fila** (fuera de las celdas): por defecto abre la nota en el editor **en su primera
  sección**, tenga las secciones que tenga. Con Settings → Editor → **Clicking a note opens** en
  `Note overview`, una nota con **más de una sección** abre en su
  [Vista de nota](#vista-de-nota-note-overview); las de una sola sección siguen yendo al editor. Una
  nota cifrada y bloqueada se abre sin más en el editor (pide desbloquear). El clic en una **celda**
  de sección va siempre a esa sección en el editor, sea cual sea el ajuste.
- **Buscando:** las notas cuyas secciones coinciden muestran el mapa desplegado sin apuntar a nada; con
  `#sección`, solo las secciones que encajan (como antes); con texto, todas, las coincidentes teñidas de
  su color y el resto atenuadas, con el término resaltado. Si la nota solo coincide por el título, se
  queda con su línea.
- Una nota **cifrada y bloqueada** no muestra secciones (no hay contenido en memoria).
- **Ajustes → Apariencia → "Sections in the sidebar":** *Folded map* (por defecto, lo de arriba) o
  *Scroll row*: las secciones de cada nota siempre visibles en una sola fila con scroll horizontal
  (bordes difuminados y flechas al desbordar), con las celdas del diseño nuevo a su ancho natural y la
  abierta en sólido; sin línea ni despliegue. Solo para este dispositivo (no se sincroniza). También desde el menú ⋯ del footer (*As map* / *As row*).
- El peek de un grupo colapsado sigue **el mismo ajuste** (línea plegada con su despliegue —que sale a
  la derecha del peek— y mapa en la nota activa, o fila con scroll), en tamaño compacto. La **vista de contenido** enseña **siempre** todas
  las secciones de cada nota como celdas en varias líneas (sin scroll), sea cual sea el ajuste.

Iconos del TitleBar:
- **⬇ update**: aparece solo si hay una versión nueva; descarga e instala in-app (muestra el %
  de descarga y luego un spinner "Installing…").
- **☁ sync**: estado del backend de sync **activo** (NoteFlow Cloud o GitHub; oculto si no hay
  ninguno). Icono: nube verde = sincronizado · verde pulsante = subiendo cambios · ↻ girando =
  sincronizando · nube ámbar = error · nube tachada ámbar = bloqueado (claves de Cloud sin
  desbloquear o primer pull fallido) · nube con flecha ámbar = **cambios sin subir** (el journal del
  backend aún tiene subidas/borrados que no llegaron, p. ej. pushes que fallaron sin red: nunca se
  muestra "Synced" mientras queden) · **triángulo ámbar** = **hay que elegir** (píldora "Action needed":
  las notas de este dispositivo vienen de otro repo que el conectado y no se sincroniza nada hasta
  elegir; el click abre ese diálogo en vez de sincronizar, y la tarjeta lo explica con un botón
  "Choose…" — ver "GitHub Sync" → "Conectar a otro repositorio"). **Click** = sync manual **completo**: baja lo remoto **y
  reintenta lo pendiente de subir** (Cloud: el mismo ciclo que el auto-sync; GitHub: drena su journal y
  luego hace pull) — no hay que esperar al siguiente tick del auto-sync. **Hover** (~450 ms) abre una
  mini-tarjeta flotante (`SyncStatusButton.tsx`, sin tooltip nativo; ~208 px) bajo el botón:
  cabecera de **una sola fila** con el nombre del repo (GitHub; `owner/repo` en el tooltip) o
  "NoteFlow Cloud" + píldora de estado (Synced / Uploading / Syncing / Error / Locked / Blocked /
  Pending / Not uploaded); filas *Last sync* (relativo; hora exacta en el tooltip) y *Pending uploads*
  (cambios del journal aún no subidos, incluidos los que están subiendo; las ediciones dentro del
  debounce de 5 s no cuentan); con *Not uploaded*, aviso ámbar "Some local changes haven't been
  uploaded yet…"; una
  **mini gráfica de barras** de la actividad de sync de esta sesión (una barra por minuto con
  actividad, hasta 24, la más reciente a la derecha; altura ∝ ficheros movidos, stub mínimo si
  fueron 0; verde = bien, ámbar = falló; tooltip "14:32 · 3 files"; crecen al abrir salvo con
  *reduced motion*; vacía → línea discontinua + "No activity yet"; con el latido del pull completo
  (al menos cada 5 min), las 24 barras abarcan ~las últimas 2 h) con leyenda "last N syncs" / "X files today" (total
  acumulado del día local en esta sesión, llevado en main — no la suma de las barras); bloque ámbar con el error si lo hay;
  bloque ámbar de **copias de conflicto** (NoteFlow Cloud o GitHub, el backend activo: "Your edits to
  N note(s) conflicted with changes made on another device and were kept as conflict copies:" + hasta 3
  títulos y "+N more", botón *Dismiss*; mientras no se descarta, el botón muestra un **punto ámbar**
  y su `aria-label` lo menciona), en el mismo bloque el de **copias sin cifrar** (una nota que cifraste
  aquí mientras otro dispositivo la editaba: "N edit(s) made on another device to a note you encrypted
  here was kept as a separate note. That copy is NOT encrypted:" + títulos — la copia se llama
  "<título> (unencrypted copy …)") y el de **notas fusionadas con conflictos**
  (NoteFlow Cloud o GitHub: "N note(s) were changed on the same lines here and on another device. Both
  versions were kept in the note — look for the ⚠️ markers:" + títulos; mismo *Dismiss* y punto); y pie compacto de **iconos con tooltip**:
  candado (Cloud: cifrado Standard / Private E2EE), rayo (Cloud: verde si Real-time conectado),
  reloj ("Auto-sync every 15 s" con GitHub y la app enfocada; "every 5 min" en Cloud) y a la derecha el engranaje que abre Ajustes → Sync. La acción
  del click ("Click to sync now" / "Click to retry" / "Unlock in Settings → Sync") va en el
  `aria-label` del botón. Sigue abierta al hacer click (se ve el sync en vivo), se mantiene al pasar
  el ratón a la tarjeta y se cierra al salir (~150 ms), al perder el foco la ventana o al redimensionar;
  mientras está abierta re-lee el estado cada 30 s.
- **⚙ settings**: abre la **ventana de Ajustes** (overlay tipo app de settings) con nav izquierda
  + panel derecho, **en General** (la primera de la nav). Secciones, **en el orden en que aparecen
  en la nav**: **General** (idioma de la
  interfaz: System/English/Español; debajo, la sección **Activity**: cabecera con "since <mes año>"
  (mes y año de la nota más antigua por `created`, en el idioma de la UI); **4 tarjetas de cifras**
  (notas —todas, archivadas incluidas—, secciones, palabras —abreviadas desde 1000, "85 k"— y
  tareas hechas "70 / 161" con barra de progreso fina; una nota cifrada bloqueada cuenta como nota
  pero no aporta secciones/palabras/tareas; palabras y tareas con las reglas del pie de las tarjetas
  de sección, `markdownTextStats`); después el bloque **"The notes you keep coming back to"**
  (seguido de un tenue "· per device", porque las tiras salen del log local; a la derecha
  "last 4 weeks"): las **4 notas tocadas más días** en los últimos 28 (hoy incluido), cada una
  con su título, una **tira de 28 celdas** (4 bloques de 7 días, de más antiguo a hoy; tocada =
  acento del tema, más tenue fuera de la primera fila; sin tocar = tinte tenue del texto atenuado; tooltip
  nativo con fecha · touched/not touched · today) y "N days" a la derecha; debajo, un eje con la
  fecha de inicio de cada bloque y "today". Sin pie de recuentos; sin notas tocadas, un texto
  vacío en lugar de las tiras. "Tocada un día" = el id está en el **log de actividad de este dispositivo**
  (`userData/activity-log.json`: ids de las notas que el usuario editó ese día en la app —editor,
  sticky, ventana de sección, menús/overviews y las ediciones del agente del chat—; nunca sync,
  imports, migración ni autoborrado) **∪** el día de su `updated` **∪** el día de su `created`;
  solo notas que siguen en el store (las borradas no tienen título). El log solo existe desde que
  el dispositivo empezó a registrar; antes solo se conoce la **última** edición de cada nota.
  Ranking: más días primero, luego la tocada más recientemente. Colores solo de tokens del tema;
  `ActivitySummary.tsx` + `src/lib/activitySummary.ts`), **Appearance** (tema/fuente/acento/colores del editor/escala/secciones del sidebar/vista cerebro),
  **Editor** (fuente/tamaño/ancho/índice/tareas marcadas al final/qué abre el clic en una nota) — grupo **Preferences** —; **Sync** (NoteFlow Cloud + GitHub),
  **AI** (sección **Assistant (AI chat)** con el proveedor del LLM y sección **Your notes and AI**: **Local AI**
  —toggle de embeddings; activada, "N notes" y botón "Reindex" con progreso—, **Profile** —"Redo
  questionnaire" → abre el cerebro en la pestaña Profile y cierra Ajustes—, **CLI skill** —toggle:
  copia la skill del CLI a `~/.claude/skills` y `~/.agents/skills`, y a Windsurf si está instalado—),
  **Account** (cuenta NoteFlow) — grupo **Services** —; **Agent tasks** (interruptor, apagado por defecto, y sus opciones; ver "Tareas con agentes"), **Data** (export/import + carpeta
  de notas), **Startup** (autostart + stickies), **Templates** (plantillas de nota) — grupo **Your
  notes** —; y **Tutorial** (el tour "What's new", ver abajo), **Keyboard shortcuts** y **About**
  (versión + updates + **Send feedback** + enlaces: repo de GitHub y **Latest release notes**, que abre
  `github.com/yagoid/noteflow/releases/latest` en el navegador) — grupo **Help**. **Send feedback** es un formulario
  para reportar bugs / sugerencias / lo que sea: tipo (Bug · Suggestion · Other, control segmentado),
  mensaje (máx. 5000 caracteres, contador, `Ctrl+Enter` envía), email opcional "solo si quieres
  respuesta" (validación laxa), checkbox **Include app and system version** (opt-in real, **desmarcado** por
  defecto y al limpiar tras enviar: versión de la app, SO + arquitectura y su versión, idioma de la
  interfaz) y nota de privacidad (va a los servidores de NoteFlow, nunca incluye notas; con sesión
  queda vinculado a la cuenta) con enlace a la política de privacidad de la web (`/privacy#feedback`). **No exige
  cuenta**. Estados Sending… / "Thanks!" (limpia el formulario) / error con hint de reintentar. Se
  guarda en la tabla `feedback` de Supabase y el desarrollador lo lee desde el dashboard
  (`FeedbackSection.tsx`, IPC `feedback:send`; ver `architecture.md` y `supabase/README.md` § 8). Cada grupo lleva un título pequeño en mayúsculas y
  un espacio de separación en la nav. Tamaño fijo proporcional a la ventana de la app. El orden y los grupos viven en el array `NAV` de
  `SettingsModal.tsx`; las labels vienen del diccionario i18n por id. La paleta de comandos y los
  atajos pueden abrirla directamente en otra sección (p. ej. shortcuts, startup, sync).
- Controles de ventana: minimizar / maximizar / cerrar (cerrar = ocultar al tray).

---

## Grupos y carpetas

Jerarquía de organización de un solo nivel de anidación: **grupo → carpeta → nota**.

### Grupos
- **Crear**: botón-icono `FolderPlus` (arriba a la derecha del `+` de nueva nota) → input de nombre debajo (nombre + color).
- **Renombrar / Eliminar / Color / View group / Archive**: menú contextual en la cabecera del grupo.
- **Aspecto ("índice con guías")**: cabecera **fija** al hacer scroll (y la de la carpeta justo
  debajo), sin cajas ni divisor: **pestaña** gris con la esquina plegada del color del grupo, nombre
  en caja normal, contador y un chevron que solo aparece al pasar el ratón o con el foco del teclado.
  Del pie de la pestaña baja una **guía** fina del color del grupo que recorre todo su contenido
  (carpetas incluidas); cada carpeta tiene su propia guía bajo su icono. Los títulos de las notas se
  alinean con el nombre de lo que las contiene (la sangría dice el nivel).
- **Nota abierta**: fondo neutro (sin tinte del grupo) y un **cursor** del color del grupo sobre la
  guía, a su altura, que **se desliza** al abrir otra nota (salta a la guía de la carpeta si está en
  una; se oculta si su carpeta está plegada). Si el grupo está **plegado**, su pestaña se tiñe y el
  título de la nota abierta aparece junto al nombre (`Personal · Diario`); una carpeta plegada que la
  contiene pinta su icono del color del grupo.
- **Colapsar / Expandir**: click en la cabecera, o Enter/Espacio con ella enfocada (estado persiste
  entre sesiones). Al plegar, la guía se recoge y las notas se desvanecen; al desplegar, la guía se
  dibuja y las notas entran escalonadas (sin animación con *reduce motion*).
- **Peek de grupo colapsado**: dejar el ratón ~400 ms sobre la cabecera de un grupo **colapsado** (con
  notas) abre a la derecha del sidebar una ventanita con sus notas en pequeño (título + fecha y, debajo,
  sus secciones como en el sidebar según *Sections in the sidebar*, en pequeño: línea plegada que se
  despliega al dejar el ratón encima y mapa abierto en la nota activa, o fila con scroll de celdas; la
  sección abierta de la nota activa va en sólido); las notas de sus **carpetas** van en la misma lista, después de
  las sueltas, con una etiqueta discreta (icono de carpeta + nombre). Altura ≈ 5 notas, con scroll.
  Arriba, un **buscador** ("Search in {grupo}…", admite `#sección`) que **recibe el foco** al abrirse:
  basta con empezar a escribir. ↑/↓ mueven la selección (la primera marcada por defecto), **Enter**
  abre la nota, **Esc** cierra y devuelve el foco donde estaba (p. ej. el editor, con su caret). Click en
  el título abre la nota y en una celda, esa sección (misma semántica que el sidebar, Ctrl/Cmd incluido);
  la nota activa va resaltada. **Abrir con click no la cierra**: la ventanita sigue abierta mientras el
  ratón esté encima (la nota recién abierta pasa a ser la activa) para poder abrir otra, y se cierra al
  sacarlo; Enter desde el buscador sí abre y cierra. Se cierra al sacar el ratón de cabecera+ventanita
  (con margen para cruzar el hueco), salvo si ya se tecleó en el buscador: entonces solo con click fuera,
  Esc o al abrir algo (un click en una nota vuelve a dejarla en modo hover: se cierra al salir).
  También al expandir el grupo, hacer scroll en el sidebar, cambiar de ventana o arrastrar. No aparece
  mientras se escribe en el editor con el ratón quieto encima, durante un drag, un rename o con un menú
  contextual abierto. Funciona igual con el sidebar fijado y flotante.
- **Ver el grupo**: click en **el nombre** del grupo (hover sutil sobre el texto), o "View group" en el
  menú contextual → abre la **vista de contenido** con ese grupo como lugar. Click en el resto de la
  cabecera = colapsar/expandir.
- **Archivar grupo**: menú contextual → "Archive group". Oculta el grupo **y todas sus notas** de
  la lista (las notas conservan su propio estado `archived`). Se revela con el mismo toggle
  **"Show archived"** del menú ⋯ del footer: los grupos archivados aparecen atenuados y al final. Para
  recuperarlo: "Unarchive group" en el menú contextual del grupo atenuado.
- **Asignar nota**: drag & drop, o menú contextual → "Add to group".
- Cada grupo tiene un color (pestaña, guías, cursor y marcas de arrastre; en **favorites**, una
  pestaña pequeña antes del título de cada favorita con grupo): los **8 colores del tema** o
  cualquier **color libre** (swatch con degradado al final de la paleta → selector nativo del SO).
- Las notas sin grupo aparecen al final: en la barra lateral, bajo la cabecera "Notes"/"Notas"; en
  la vista de contenido ("Ungrouped"/"Sin grupo") y en la vista de nota ("No group"/"Sin grupo").

### Carpetas (subcarpetas dentro de un grupo)
- **Crear**: desde el submenú "Move to folder" → "+ New folder…" o el menú contextual del grupo
  ("New folder"; también en la columna de lugares de la vista de contenido, donde abre el campo tras las
  carpetas del grupo).
- **Mover nota a carpeta**: menú contextual de la nota → "Move to folder" (submenú con las
  carpetas del grupo). "Group root" la saca de la carpeta sin sacarla del grupo.
- **Renombrar / Cambiar icono / Eliminar**: menú contextual de la cabecera de carpeta (o de la carpeta
  en la columna de lugares de la vista de contenido). Al borrar una carpeta sus notas vuelven a la raíz
  del grupo.
- **Icono personalizado**: "Change icon" despliega dentro del menú una rejilla de iconos (trabajo,
  personal, casa, ideas, libro, código, calendario, viajes, música…, 27 en total; tooltip con su nombre)
  con "Default" primero (vuelve al icono de carpeta). El actual va marcado con un anillo; elegir uno lo
  aplica y cierra el menú. Se ve en el sidebar, la vista de contenido, el peek de grupo y las listas de
  "Move to folder". Se sincroniza con `folders.json`.
- **Colapsar / Expandir**: independiente de los grupos (estado persistido). El icono de carpeta por
  defecto abre su solapa cuando está expandida (los iconos personalizados no tienen solapa).
- **Reordenar carpetas**: arrastrar la cabecera de una carpeta (sidebar) o la carpeta en la columna de
  lugares de la vista de contenido y soltarla sobre otra carpeta **del mismo grupo**; una línea marca si
  queda antes o después (en el sidebar cuenta todo el bloque de la carpeta, con sus notas). El orden es el
  campo `order` de `folders.json` (se sincroniza) y lo siguen el sidebar, la vista de contenido y el peek.
  No mueve carpetas entre grupos.

> Grupos y carpetas se guardan en `groups.json` / `folders.json` dentro del dir de notas y **se
> sincronizan con GitHub** (no en `settings.json`).

---

## Búsqueda y filtros

### Búsqueda global (sidebar)
- `Ctrl+Shift+F` → enfoca el input de búsqueda del sidebar (con el sidebar flotante, abre el panel).
- Busca en tiempo real en: títulos, contenido y tags.
- Case-insensitive, sin acentos.

> Nota: `Ctrl+F` está reservado para "Find in note" (búsqueda dentro del editor).

### Command palette
- `Ctrl+P` → abre la paleta de comandos: buscar notas y ejecutar acciones rápidas (nueva nota,
  abrir carpeta de notas, etc.). Navegación con ↑↓, Enter para seleccionar, Esc para cerrar.
- **Comandos de IA / Cerebro:** la paleta incluye accesos directos a la vista cerebro y al panel
  de IA: **Open Brain** (grafo 3D), **Chat with AI** (abre el cerebro en la pestaña Chat),
  **Find related notes** (pestaña Related), **AI profile** (segundo cerebro) y **AI provider
  settings** (configurar modelo/clave). Todos abren la brain view y enrutan el `AiPanel` a la
  pestaña pedida. Con el asistente en **Off**, *Chat with AI*, *Ask AI a question…* y *AI profile*
  no aparecen.
- **Ask AI a question…** es un sub-modo inline (como "Create group"): escribes la pregunta en la
  propia paleta y Enter abre el cerebro + chat y la envía directamente (en un chat nuevo). Si no
  hay proveedor LLM configurado, la pregunta queda en cola y se envía en cuanto configuras uno.
- **What's new / Tutorial** abre el tour completo de novedades (ver "Tour What's new").

### Fechas
- No hay filtro de fecha ni calendario: la **vista de contenido**, en su orden por defecto («By date»),
  agrupa las notas en bloques por fecha (Today, Yesterday, This week, Last 30 days, Earlier); el selector
  de la cabecera permite verlas «In order», por grupos y carpetas. El sidebar tampoco tiene filtro de fecha (solo
  búsqueda, tags y archived).

### Filtros por tags
- Click en un tag del sidebar → filtra notas con ese tag. Click de nuevo → limpia.

### Notas archivadas
- Ocultas por defecto. Toggle `Show archived` / `Hide archived` en el menú ⋯ del footer. El mismo
  toggle revela también los **grupos archivados** (atenuados, al final de la lista).

### Footer del sidebar
- Franja fija bajo la lista (divisor de borde a borde). A la izquierda, una **línea de identidad** en
  una sola línea (si no cabe, se recorta con "…"; el círculo y el ⋯ nunca se encogen):
  - **Sin plan de NoteFlow**: círculo pequeño con la inicial (gris discreto según el tema) ·
    `<usuario> · <almacenamiento>`. Usuario = nombre de la carpeta home del sistema. Almacenamiento =
    *Local notes*, *GitHub · <repo>* (solo el nombre del repo) o *NoteFlow Cloud*, sin estado de sync.
    La inicial es la del usuario, o la del correo si hay sesión (sesión sin plan activo se ve igual).
  - **Con plan activo**: `<usuario> · <Plan> ⌄` (*Bundle*, *Cloud* o *AI*; inicial del correo de la
    cuenta). El nombre del plan es un mini desplegable hacia arriba: **Sync** (Ajustes → Sync) y **AI**
    (Ajustes → AI). Se cierra al elegir, con clic fuera o `Esc`.
- A la derecha, **⋯** ("More options") abre un menú hacia arriba. Sin plan activo (con o sin sesión),
  arriba del todo y separado, **Sync** (abre Ajustes → Sync); con plan no aparece porque ya está en el
  desplegable del plan. Luego tres bloques:
  **Theme** — *Light* / *Dark*: cada uno vuelve al **último tema de ese tipo** que usó el usuario
  (p. ej. Dark → Tokyo Night si fue el último oscuro), con NoteFlow Light / NoteFlow Dark si no hay
  ninguno recordado; el check marca el tipo del tema activo (con Dracula, *Dark*). Se recuerda elija el
  tema donde lo elija (Ajustes → Apariencia, este menú o llegado por sync) y se sincroniza con el tema
  · **Sections** — *As map* / *As row* (el ajuste "Sections in the sidebar", solo en este
  dispositivo) · **Show archived** / **Hide archived**. Se cierra al elegir, con clic fuera o `Esc`.

### Orden de la lista
- **Sección favorites** (top del sidebar): notas marcadas como favoritas, en orden manual (drag-to-reorder).
- **Resto**: por última modificación (más reciente arriba), o en el orden manual si se ha arrastrado alguna nota.
- Las notas favoritas **también aparecen en su grupo/carpeta** normal (no se ocultan de ahí).

---

## Menú contextual (right-click en nota del sidebar)

Click sobre la **nota**:
```
  ⭐ Add to favorites / Remove from favorites
  🔒 Unlock / Lock / Remove encryption   (solo si está cifrada)
  📋 Duplicate note
  ⇪ Export note…          ← popup de exportación con esta nota preseleccionada (no si está bloqueada)
  📦 Archive / Unarchive
  ─────────────
  📁 Move to folder ▸  /  Remove from group     (si está en un grupo)
  📁 Add to group ▸                              (si no tiene grupo)
  ─────────────
  ⧉ Open as Sticky Note   ← primera sección (no si está bloqueada)
  ▥ Open alongside        ← abre en paralelo (split); también con la nota bloqueada
  ⧉ Open in New Window    ← ventana solo-editor de la nota (no en notas cifradas)
  ⊞ Note overview         ← vista de la nota (no en una ventana de sección ni si ya está abierta)
  ─────────────
  🗑 Delete note   ← rojo
```

El menú de nota y el de sección ofrecen **"Note overview"** (la vista de nota) como última opción del
grupo de abrir, justo antes de borrar; también se abre con el botón ⊞ del editor. Abierto desde el `⋯` de la vista de nota, el mismo menú añade **Rename note** arriba (renombra
en el título de la cabecera). **Open in New Window** reutiliza la ventana de sección (`openSectionWindow`), que muestra la
nota completa con sus tabs: se abre en la sección en la que se abriría la nota al pulsarla (la última
activa en esta sesión, `activeSectionByNote`; si no, la primera).

Click sobre un **tag de sección** (sidebar, vista de contenido, tarjetas de la vista de nota) o sobre un
**tab del editor**: se ocultan las acciones de nota (favorito, archivar, split, duplicar/exportar nota,
grupo/carpeta) y aparecen las de sección:
```
  🔒 Unlock / Lock / Remove encryption   (solo si está cifrada)
  ─────────────
  ✎ Rename section                        ← solo en el tab del editor: renombrado inline en el tab
  👁 Hide from AI / Show to AI            (no en notas cifradas)
  ⧉ Duplicate section                     ← copia a la derecha y navega a ella
  🎨 Section color
  ─────────────
  ⧉ Open as Sticky Note                   ← abre esa sección
  ▥ Open alongside                        ← panel nuevo en esa sección (no en una ventana de sección)
  ⧉ Open in New Window                    ← ventana solo-editor en esa sección (no en notas cifradas)
  ⊞ Note overview                         (no en una ventana de sección ni si ya está abierta)
  ─────────────
  🗑 Delete section  (o Delete note si es la única sección)   ← rojo
```

---

## Temas visuales

14 temas, accesibles desde **Settings → Appearance** (⚙ del TitleBar). Default: **NoteFlow Dark**.

| Modo | Temas |
|---|---|
| Dark (11) | NoteFlow Dark, Tokyo Night, Midnight Blue, Carbon, VS Code Dark, Dracula, True Godot, GruvBox Dark, Obsidian, Emerald Forest, Synthwave |
| Light (3) | NoteFlow Light, Arctic Day, Parchment |

Persisten entre sesiones y definidos en `src/lib/themes.ts` como sets de CSS vars.

**Personalización sobre el tema** (misma pantalla, todo con presets + selector de color libre y
reset por control): **fuente** de la app, **color de acento** y **colores del editor** — H1, H2, H3,
**cursiva**, **código inline** y el **borde izquierdo de las citas** ("Quote"). Cada control sin tocar sigue al tema (y cambia con él); el panel muestra un **preview en
vivo** de todo.

- **Swatches** (iguales en la fila de acento y en las 6 del editor): primero **"Text colour (follows
  the theme)" / "Color del texto (sigue al tema)"** — el color del texto del tema activo (blanco/claro
  en temas oscuros, negro/oscuro en claros) que **cambia solo al cambiar de tema**, para que un color
  oscuro elegido en un tema claro no se pierda en uno oscuro; luego 9 presets de saturación media
  que se leen en temas claros y oscuros (azul, teal, salvia, ocre, terracota, rosa, malva, violeta y
  gris pizarra); al final el **selector de color libre** (círculo con degradado cónico). Botones
  "Theme default" / reset por fila para volver al tema. El resumen bajo el preview muestra el acento
  como *theme*, *text* o *custom*.

**Sync entre dispositivos:** el tema y toda esta personalización (más los ajustes del editor:
tamaño/familia de fuente, ancho legible e índice flotante) viajan en `ui-settings.json` dentro del dir de notas,
así que con cualquier sync activo (GitHub o Cloud) la apariencia sigue al usuario a cada máquina
y se aplica en caliente al recibir un pull. La **escala de UI** y el **idioma** quedan fuera
a propósito (por dispositivo).

---

## Tags

- Se definen con `#nombre` en el contenido de cualquier sección.
- Colores asignados automáticamente por nombre (8 colores consistentes).
- Aparecen en: sidebar (sección Tags), tarjeta de nota, header del editor.
- Click en un tag del sidebar → filtra todas las notas con ese tag.

---
