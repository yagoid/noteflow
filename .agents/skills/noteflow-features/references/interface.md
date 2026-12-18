# Interfaz: estructura visual, barra lateral, grupos, búsqueda y temas

- [Estructura visual de la app](#estructura-visual-de-la-app)
- [Grupos y carpetas](#grupos-y-carpetas)
- [Búsqueda y filtros](#búsqueda-y-filtros)
- [Menú contextual (right-click en nota del sidebar)](#menú-contextual-right-click-en-nota-del-sidebar)
- [Temas visuales](#temas-visuales)
- [Tags](#tags)

## Estructura visual de la app

```
┌─ TitleBar ─────────────────────────────────────────────────────────┐
│  NOTEFLOW  [🧠 brain] [⬇ update] [☁ sync]        [⚙ settings] [─ □ ×] │
├─ Sidebar (redimensionable) ─────────────┬─ Editor area ─────────────┤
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

`[▦]` = vista de contenido · `[📌⮜]` = interruptor fijar / contraer el sidebar (§ "Sidebar fijado /
flotante") · `◥` = pestaña del grupo (esquina plegada de su color) · `┆` = guía del grupo o de la carpeta
· `┃` = cursor de la nota abierta sobre su guía (§ "Grupos y carpetas").

### Sidebar fijado / flotante

- **Dos modos.** *Fijado* (por defecto): el sidebar ocupa su ancho en el layout. *Flotante*: el
  contenido usa todo el ancho y el sidebar aparece como **panel superpuesto** al acercar el ratón al
  borde izquierdo.
- **Interruptor:** el botón junto al buscador (y `Ctrl+'`); en fijado se ve "pulsado" ("Collapse
  sidebar"), en flotante "Pin sidebar". **No** hay otro botón para desplegar. El modo es un ajuste local
  del dispositivo (no se sincroniza).
- **Mini-vista** (flotante plegado): tira vertical finísima y translúcida en el borde izquierdo, **sin
  texto**, con una marca por fila del sidebar en el mismo orden y respetando filtros, archivadas y
  plegados (notas con los colores de sus primeras secciones, grupos en su color, carpetas, cabeceras).
  Con muchas notas muestra una ventana centrada en la nota activa, como un minimapa. El texto del
  editor deja un pequeño margen para no quedar debajo.
- **Panel flotante:** el sidebar completo con el mismo ancho, entrando desde la izquierda, en toda la
  altura bajo la barra de título; cabecera y pie fijos y solo la lista hace scroll. La mini-vista se
  alinea con el texto del panel de más a la izquierda (bajo pestañas, título y toolbar, o bajo la
  cabecera del pane o de la vista).
- **Abre** al dejar el ratón sobre la mini-vista un instante (no salta si se está seleccionando texto
  con el botón pulsado) o con un clic; **cierra** poco después de salir. Se queda abierto mientras haya
  foco de escritura dentro (búsqueda, renombrar, nuevo grupo/carpeta), un menú o modal lanzado desde él,
  o un arrastre en curso (arrastrar notas al editor, a la sticky o a otro grupo sigue funcionando).
  Seleccionar una nota no lo cierra. **Escape** lo cierra y devuelve el foco al editor. `Ctrl+Shift+F`
  lo abre y enfoca la búsqueda.
- La **vista cerebro** no cambia: su sidebar de notas se muestra u oculta aparte, nunca flota. La
  **vista de tareas con agentes** funciona como el editor (flotante por defecto, el mismo interruptor),
  con su elección recordada aparte de la del editor.

### Item de nota del sidebar (mapa plegado)

Cada nota muestra título + fecha (candado si está cifrada, reloj si es temporal) y, debajo, sus
**secciones** en el lenguaje del mapa de secciones del editor.

- **Nota cerrada → línea plegada:** una línea fina con un tramo por sección, de su color y tan ancho
  como larga es la sección (las vacías, un tramo mínimo; con muchas, los tramos se estrechan sin
  salirse; las ocultas a la IA, más tenues). Al pasar por la fila la línea se engrosa sin mover la
  lista. **Clic en un tramo** abre la nota en esa sección (`Ctrl/Cmd+clic`, en un panel aparte).
- **Despliegue:** con el ratón quieto un instante sobre **cualquier parte de la fila** de una nota
  cerrada con 2 o más secciones, aparece **a la derecha de la barra** el mapa de esa nota con los
  nombres. Barrer la lista no lo abre; con un panel abierto, pasar a otra nota lo cambia casi al
  instante, y al ir en diagonal hacia el panel las filas que cruzas no se lo quedan. Se cierra al salir
  de fila y panel, al hacer scroll o al teclear. Sus celdas tienen la preview de sección al hover y el
  menú de sección; **clic en una celda** abre la nota en esa sección y el mapa se despliega desde su
  línea. Si la ventana no deja sitio a la derecha, el panel flota encima de la línea.
- **Nota abierta → mapa:** la línea se despliega en un bloque de celdas (como las pestañas del editor,
  en pequeño): neutras con la esquina doblada del color y la sección abierta en sólido. Al cambiar de
  sección o de nota todo se reparte con una animación suave (sin ella con reducir movimiento). Celdas
  accesibles con Tab y Enter/Espacio. **Máximo 2 filas** (el editor, 3): las que no caben se agrupan en
  **`+N`** (la sección abierta siempre se ve), que despliega todas con una celda para volver a plegar;
  ninguna de las dos abre la nota. Al cambiar de nota, el mapa vuelve a plegado.
- **Clic en la fila** (fuera de las celdas): abre la nota en el editor **en su primera sección**. Con
  Settings → Editor → **Clicking a note opens** en `Note overview`, una nota con **más de una sección**
  abre en su [vista de nota](views.md#vista-de-nota-note-overview). Una nota cifrada bloqueada va
  siempre al editor (pide desbloquear). El clic en una **celda** va siempre a esa sección en el editor.
- **Buscando:** las notas cuyas secciones coinciden muestran el mapa desplegado; con `#sección`, solo
  las que encajan; con texto, todas, las coincidentes teñidas y el resto atenuadas, con el término
  resaltado. Ninguna coincidencia queda escondida tras `+N`. Si solo coincide el título, queda la línea.
- Una nota **cifrada y bloqueada** no muestra secciones (no hay contenido en memoria).
- **Ajustes → Apariencia → "Sections in the sidebar"** (también en el ⋯ del footer, *As map* / *As
  row*): *Folded map* (por defecto, lo descrito) o *Scroll row* (todas las secciones siempre visibles en
  una fila con scroll horizontal, sin línea ni despliegue). Solo para este dispositivo.
- El **peek de un grupo colapsado** sigue el mismo ajuste en tamaño compacto. La **vista de contenido**
  enseña siempre todas las secciones como celdas, sea cual sea el ajuste.

### Barra de título

- **⬇ update:** solo si hay una versión nueva; descarga e instala in-app (porcentaje y luego
  "Installing…").
- **☁ sync:** estado del backend de sync **activo** (NoteFlow Cloud o GitHub; oculto si no hay
  ninguno). § "Botón de sync y su tarjeta".
- **⚙ settings:** abre la ventana de Ajustes en General (§ "Ventana de Ajustes").
- Controles de ventana: minimizar / maximizar / cerrar (cerrar = ocultar al tray).

### Botón de sync y su tarjeta

- **Estados del icono:** sincronizado (verde), subiendo (verde pulsante), sincronizando (girando),
  error (ámbar), bloqueado (tachado: claves de Cloud sin desbloquear o primer pull fallido), **cambios
  sin subir** (el journal del backend aún tiene subidas o borrados pendientes: **nunca** se muestra
  "Synced" mientras queden) y **hay que elegir** (triángulo, "Action needed": las notas de este
  dispositivo vienen de otro repo que el conectado y no se sincroniza nada hasta elegir; ver
  `.agents/skills/noteflow-features/references/sync-account.md` § "Conectar a otro repositorio (las
  notas vienen de otro sitio)").
- **Clic** = sync manual **completo**: baja lo remoto **y reintenta lo pendiente de subir** (no hay que
  esperar al siguiente auto-sync). Con "Action needed", abre el diálogo de elegir. La acción va en el
  `aria-label` del botón.
- **Hover** abre una mini-tarjeta (sin tooltip nativo) con:
  - cabecera de una fila: nombre del repo (GitHub) o "NoteFlow Cloud" + píldora de estado;
  - *Last sync* (relativo) y *Pending uploads* (cambios del journal aún no subidos; las ediciones dentro
    del debounce no cuentan); con cambios sin subir, un aviso;
  - una **mini gráfica** de la actividad de sync de la sesión (una barra por minuto con actividad, la
    más reciente a la derecha; altura según ficheros movidos; verde bien, ámbar falló), con leyenda y el
    total de ficheros del día en esta sesión;
  - el error, si lo hay;
  - avisos de **copias de conflicto**, de **copias sin cifrar** (una nota que cifraste aquí mientras otro
    dispositivo la editaba: la edición ajena se guarda como nota aparte **sin cifrar**) y de **notas
    fusionadas con conflictos** (marcadas con ⚠️ en la nota), con títulos y *Dismiss*; mientras no se
    descartan, el botón lleva un **punto ámbar**;
  - un pie de iconos con tooltip: cifrado (Cloud), Real-time (Cloud), frecuencia del auto-sync y el
    engranaje a Ajustes → Sync.
- La tarjeta sigue abierta al hacer clic (se ve el sync en vivo) y al pasar el ratón a ella; se cierra
  al salir, al perder el foco la ventana o al redimensionar.

### Ventana de Ajustes

Overlay con navegación a la izquierda y panel a la derecha, de tamaño proporcional a la ventana. Se abre
en **General**; la paleta y los atajos pueden abrirla en otra sección. Secciones por grupo, en el orden
de la navegación (el orden vive en `src/components/Settings/SettingsModal.tsx`):

- **Preferences:** **General** (idioma de la interfaz: System/English/Español, y § "Activity"),
  **Appearance** (tema, fuente, acento, colores del editor, escala, secciones del sidebar, vista
  cerebro), **Editor** (fuente, tamaño, ancho, índice, tareas marcadas al final, qué abre el clic en una
  nota).
- **Services:** **Sync** (NoteFlow Cloud + GitHub); **AI** (*Assistant*: proveedor del LLM; *Your notes
  and AI*: **Local AI** —embeddings y "Reindex"—, **Profile** —"Redo questionnaire" abre el cerebro en
  la pestaña Profile—, **CLI skill** —copia la skill del CLI a `~/.claude/skills`, `~/.agents/skills` y
  a Windsurf si está—, y Autocomplete, oculto mientras no tenga proveedor); **Account** (cuenta NoteFlow).
- **Your notes:** **Agent tasks** (interruptor apagado por defecto y sus opciones; ver
  `.agents/context/agent-tasks/product.md`), **Data** (export/import y carpeta de notas), **Startup**
  (autostart y stickies), **Templates**.
- **Help:** **Tutorial** (tour "What's new"), **Keyboard shortcuts** y **About** (versión, updates,
  **Send feedback** y enlaces al repo y a las últimas release notes).

### Activity

En Ajustes → General: "since <mes año>" (la nota más antigua), **4 cifras** (notas —archivadas
incluidas—, secciones, palabras y tareas hechas con barra de progreso; una nota cifrada bloqueada
cuenta como nota pero no aporta lo demás) y **"The notes you keep coming back to"**: las 4 notas tocadas
más días en las últimas 4 semanas, cada una con una tira de 28 días y "N days", ordenadas por días y
luego por la más reciente. Sin notas tocadas, un texto vacío.

- "Tocada un día" = el id está en el **log de actividad de este dispositivo**
  (`userData/activity-log.json`: notas que el usuario editó ese día en la app —editor, sticky, ventana
  de sección, menús, vistas y ediciones del agente del chat—; **nunca** sync, imports, migración ni
  autoborrado) **o** ese día es su `updated` o su `created`. Por eso el bloque lleva "· per device", y
  antes de que el dispositivo empezara a registrar solo se conoce la última edición. Las notas borradas
  no cuentan. Cálculo: `src/lib/activitySummary.ts`.

### Send feedback

Formulario en About para reportar bugs, sugerencias o lo que sea: tipo (Bug · Suggestion · Other),
mensaje (con contador y tope; `Ctrl+Enter` envía), email opcional "solo si quieres respuesta",
**Include app and system version** (opt-in real: **desmarcado** por defecto y al limpiar tras enviar) y
nota de privacidad (va a los servidores de NoteFlow, nunca incluye notas; con sesión queda vinculado a
la cuenta) con enlace a la política de privacidad. **No exige cuenta.** Se guarda en Supabase y el
desarrollador lo lee desde el dashboard: `supabase/README.md` § "8. Feedback in-app (reportes de bugs /
sugerencias)".

---

## Grupos y carpetas

Jerarquía de un solo nivel de anidación: **grupo → carpeta → nota**. Grupos y carpetas se guardan en
`groups.json` / `folders.json` dentro del dir de notas y **se sincronizan** (no van en `settings.json`).

### Grupos

- **Crear:** botón-icono de nuevo grupo, junto al `+` de nueva nota (nombre + color).
- **Renombrar / Eliminar / Color / View group / Archive:** menú contextual de la cabecera del grupo.
- **Aspecto ("índice con guías"):** cabecera **fija** al hacer scroll (y la de la carpeta justo
  debajo), sin cajas: **pestaña** gris con la esquina plegada del color del grupo, nombre, contador y un
  chevron que solo aparece con hover o foco. De la pestaña baja una **guía** fina del color del grupo
  que recorre todo su contenido; cada carpeta tiene su propia guía. La sangría dice el nivel.
- **Nota abierta:** fondo neutro y un **cursor** del color del grupo sobre la guía, que **se desliza**
  al abrir otra nota. Si el grupo está **plegado**, su pestaña se tiñe y el título de la nota abierta
  aparece junto al nombre (`Personal · Diario`).
- **Colapsar / Expandir:** clic en la cabecera o Enter/Espacio con ella enfocada (persiste entre
  sesiones), con animación de guía y notas (sin ella con reducir movimiento).
- **Ver el grupo:** clic en **el nombre** del grupo o "View group" → la vista de contenido con ese
  grupo como lugar. Clic en el resto de la cabecera = colapsar/expandir.
- **Archivar grupo:** oculta el grupo **y todas sus notas** (las notas conservan su propio `archived`).
  "Show archived" del ⋯ del footer los muestra atenuados y al final; "Unarchive group" lo recupera.
- **Asignar nota:** drag & drop o menú contextual → "Add to group".
- **Color:** los **8 colores del tema** o un **color libre** (selector nativo del SO). En favorites, una
  pestaña pequeña del color del grupo antes del título.
- Las notas sin grupo van al final: "Notes" en el sidebar, "Ungrouped" en la vista de contenido y "No
  group" en la vista de nota.

### Peek de grupo colapsado

Dejar el ratón un momento sobre la cabecera de un grupo **colapsado** abre a la derecha del sidebar una
ventanita con sus notas en pequeño (título, fecha y secciones según *Sections in the sidebar*); las de
sus carpetas van después de las sueltas, con una etiqueta discreta. Funciona igual con el sidebar fijado
y flotante.

- Arriba, un **buscador** (admite `#sección`) que **recibe el foco** al abrirse: basta con escribir. ↑/↓
  mueven la selección, **Enter** abre la nota, **Esc** cierra y devuelve el foco donde estaba (p. ej. el
  editor con su caret).
- Clic en el título abre la nota y en una celda, esa sección (como en el sidebar, `Ctrl/Cmd` incluido).
  **Abrir con clic no la cierra**: sigue abierta mientras el ratón esté encima, para abrir otra; Enter
  desde el buscador sí abre y cierra.
- Se cierra al sacar el ratón de cabecera + ventanita, salvo si ya se tecleó en el buscador (entonces
  solo con clic fuera, Esc o al abrir algo). También al expandir el grupo, hacer scroll en el sidebar,
  cambiar de ventana o arrastrar. No aparece mientras se escribe en el editor con el ratón quieto
  encima, durante un drag, un rename o con un menú abierto.

### Carpetas (subcarpetas dentro de un grupo)

- **Crear:** "Move to folder" → "+ New folder…", o "New folder" en el menú del grupo (también en la
  columna de lugares de la vista de contenido).
- **Mover nota:** menú de la nota → "Move to folder"; "Group root" la saca de la carpeta sin sacarla del
  grupo.
- **Renombrar / Cambiar icono / Eliminar:** menú de la cabecera de carpeta (o de la carpeta en la vista
  de contenido). Al borrar una carpeta, sus notas vuelven a la raíz del grupo.
- **Icono personalizado:** "Change icon" despliega una rejilla de iconos con "Default" primero. Se ve en
  el sidebar, la vista de contenido, el peek y las listas de "Move to folder", y se sincroniza.
- **Colapsar / Expandir:** independiente de los grupos (persistido).
- **Reordenar:** arrastrar una carpeta (sidebar o vista de contenido) sobre otra **del mismo grupo**;
  una línea marca antes o después. El orden es el campo `order` de `folders.json` (se sincroniza). No
  mueve carpetas entre grupos.

---

## Búsqueda y filtros

### Búsqueda global (sidebar)

- `Ctrl+Shift+F` enfoca el buscador del sidebar (con el sidebar flotante, abre el panel). `Ctrl+F` está
  reservado para "Find in note".
- En tiempo real sobre títulos, contenido y tags; sin distinguir mayúsculas ni acentos.

### Command palette

- `Ctrl+P`: buscar notas y ejecutar acciones rápidas (nueva nota, abrir carpeta de notas…). ↑↓, Enter,
  Esc.
- **IA / Cerebro:** **Open Brain**, **Chat with AI**, **Find related notes**, **AI profile** y **AI
  provider settings** abren la vista cerebro en la pestaña pedida. Con el asistente en **Off**, *Chat
  with AI*, *Ask AI a question…* y *AI profile* no aparecen.
- **Ask AI a question…** es un sub-modo en línea: escribes la pregunta en la paleta y Enter abre el
  cerebro y la envía en un chat nuevo. Sin proveedor configurado, queda en cola hasta que haya uno.
- **What's new / Tutorial** abre el tour de novedades.

### Fechas

No hay filtro de fecha ni calendario. La vista de contenido, en su orden «By date», agrupa las notas
por bloques de fecha (Today, Yesterday, This week, Last 30 days, Earlier).

### Tags y archivadas

- Clic en un tag del sidebar filtra las notas con ese tag; otro clic limpia.
- Las archivadas están ocultas por defecto; `Show archived` / `Hide archived` en el ⋯ del footer las
  muestra, junto con los grupos archivados (atenuados, al final).

### Footer del sidebar

- A la izquierda, una **línea de identidad** de una sola línea (se recorta con "…"):
  - **Sin plan:** círculo con la inicial · `<usuario> · <almacenamiento>` (usuario = carpeta home del
    sistema; almacenamiento = *Local notes*, *GitHub · <repo>* o *NoteFlow Cloud*, sin estado de sync).
    Con sesión, la inicial es la del correo.
  - **Con plan activo:** `<usuario> · Cloud ⌄` (el único plan de pago): el plan es un mini
    desplegable con **Sync** y **AI** (abren su sección de Ajustes).
- A la derecha, **⋯** abre un menú hacia arriba: **Sync** arriba (solo sin plan activo; con plan ya está
  en su desplegable), y los bloques **Theme** (*Light* / *Dark*: cada uno vuelve al **último tema de
  ese tipo** que usó el usuario, o a NoteFlow Light/Dark; se recuerda elija el tema donde lo elija y se
  sincroniza), **Sections** (*As map* / *As row*) y **Show archived** / **Hide archived**.

### Orden de la lista

- **favorites** arriba, en orden manual (arrastrar para reordenar). Las favoritas **también aparecen en
  su grupo/carpeta**.
- **Resto:** por última modificación (más reciente arriba), o en el orden manual si se ha arrastrado
  alguna nota.

---

## Menú contextual (right-click en nota del sidebar)

Un mismo menú con distinto contenido según el objetivo: clic derecho **sobre la nota** (zona sin
sección) muestra las acciones de nota; sobre un **tag de sección** (sidebar, vista de contenido,
tarjetas de la vista de nota) o un **tab del editor**, solo las de la sección más unas pocas comunes.

Sobre la **nota**:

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

Abierto desde el `⋯` de la vista de nota, añade **Rename note** arriba. **Open in New Window** abre la
nota completa con sus pestañas en la sección en que se abriría al pulsarla (la última activa en esta
sesión; si no, la primera).

Sobre una **sección**:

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

14 temas (11 oscuros y 3 claros; la lista vive en `src/lib/themes.ts`) en **Settings → Appearance**;
por defecto **NoteFlow Dark**.

- **Personalización sobre el tema** (presets + color libre y reset por control, con preview en vivo):
  **fuente** de la app, **color de acento** y **colores del editor** (H1, H2, H3, cursiva, código inline
  y el borde de las citas). Cada control sin tocar sigue al tema y cambia con él.
- **Swatches:** el primero es **"Text colour (follows the theme)"**, el color del texto del tema activo,
  que **cambia solo al cambiar de tema**. Motivo: un color oscuro elegido en un tema claro no debe
  perderse en uno oscuro. Después, 9 presets de saturación media que se leen en temas claros y oscuros,
  y al final el selector de color libre.
- **Sync entre dispositivos:** el tema, esta personalización y los ajustes del editor (fuente, tamaño,
  ancho legible, índice…) viajan en `ui-settings.json` dentro del dir de notas, así que con cualquier
  sync la apariencia sigue al usuario y se aplica en caliente al recibir un pull. La **escala de UI** y
  el **idioma** quedan fuera a propósito (por dispositivo).

---

## Tags

- Se definen con `#nombre` en el contenido de cualquier sección.
- Color asignado automáticamente por nombre (8 colores consistentes).
- Aparecen en el sidebar (sección Tags), la tarjeta de la nota y la cabecera del editor; clic en uno del
  sidebar filtra las notas con ese tag.
