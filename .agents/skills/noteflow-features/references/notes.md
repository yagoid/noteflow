# Notas y secciones: crear, organizar, vincular, navegar

- [Gestión de notas](#gestión-de-notas)
- [Notas temporales](#notas-temporales)
- [Notas vinculadas (archivos de texto externos)](#notas-vinculadas-archivos-de-texto-externos)
- [Atrás / Adelante (navegación tipo navegador)](#atrás--adelante-navegación-tipo-navegador)
- [Vista en paralelo (split)](#vista-en-paralelo-split)
- [Abrir sección en otra ventana](#abrir-sección-en-otra-ventana)
- [Secciones dentro de una nota](#secciones-dentro-de-una-nota)
- [Previsualización de sección al hover](#previsualización-de-sección-al-hover)

## Gestión de notas

### Crear
- `Ctrl+N` → nota nueva instantánea.
- `Ctrl+Shift+N` → **nota temporal** (se autoelimina en 24h).
- Botón grande **`+`** (solo icono, sin texto; tooltip "New note (Ctrl+N)…") en el sidebar, bajo el
  buscador. A su derecha, una columna con dos botones-icono apilados de la misma altura total:
  arriba **nuevo grupo** (`FolderPlus`) y debajo **nota temporal** (`Timer`). **Click derecho** sobre
  el `+` → "Temporary note (24h)" y **"Link file…"** (ver "Notas vinculadas").
- Desde el tray (menú o `New Note`).

### Organizar
- **Favorites** → aparece en la sección "favorites" al top del sidebar (etiqueta pequeña + notas planas). La nota también sigue visible en su grupo si tiene uno. Toggle desde el menú contextual o el botón ⭐ en la toolbar del editor.
- **Drag-to-reorder** → las notas se pueden arrastrar dentro de su contexto (favorites, grupo, carpeta o sin grupo) para fijar un orden manual. El orden persiste en `note-order.json` (sincronizado con GitHub). Una línea indicadora muestra dónde se insertará la nota al soltar.
- **Drag-to-move (entre grupos/carpetas)** → arrastrar una nota y soltarla sobre **otro grupo** (cabecera o cuerpo) la reasigna a la raíz de ese grupo; soltarla sobre una **carpeta** la mueve a esa carpeta. Mientras se arrastra, el destino se marca con un **subrayado del color del grupo** que crece bajo su cabecera, su guía a pleno color, el resto de la lista atenuado y, al final de su lista, un hueco discontinuo **"Drop in {nombre}"** (si la nota no está ya ahí). Un grupo o carpeta **plegado** se abre solo tras ~650 ms encima (y se queda abierto). Reordenar dentro del mismo contexto y mover a otro distinto conviven en el mismo gesto (la cabecera de un grupo colapsado también es zona de drop). Equivale a `updateNote({ group, folder })`; sin IPC nuevo.
- **Archive** → se oculta de la lista principal (toggle "Show archived" en el menú ⋯ del footer).
- **Duplicate** → copia completa con todas sus secciones; conserva el grupo y la carpeta de la original.
- **Open alongside** → abre la nota en paralelo (vista dividida) junto a la actual.
- **Asignar a grupo / carpeta** → drag & drop o menú contextual.
- **Delete** → con confirmación modal.

### Propiedades de una nota
- Título editable (auto-save). Título por defecto: `DD/MM/YYYY`. **Enter** en el título lo confirma y
  lleva el foco al cuerpo de la sección activa con el cursor al principio (Modo markdown y Modo texto;
  no actúa durante composición IME ni con modificadores).
- Una nota **recién creada** (`+`, `Ctrl+N`, nota temporal, *Duplicate*, *New note* de grupo/carpeta,
  paleta, tray) se abre con el **título enfocado y seleccionado** para escribir el nombre encima; el
  cuerpo no se autoenfoca en ese caso (`newlyCreatedNoteId` del store → `titleClaimsFocus` en
  `NoteEditor.tsx`, que apaga el `autoFocus` del `Editor` al montar). Las notas desde plantilla o perfil
  IA no (`createPopulatedNote`). Abrir una nota existente sigue enfocando el cuerpo.
- Tags: extraídos automáticamente del contenido con `#nombre`.
- Timestamps: `created` y `updated` automáticos. Cada **sección** guarda además su propio `created`
  (al crearla); las secciones antiguas sin él muestran la fecha de creación de la nota.
- Bajo el título, el editor muestra `Created <fecha · hora>`: la creación de la **sección activa**
  (cambia al cambiar de pestaña; en split, la de cada panel). No se muestra la fecha de edición.
- Estado: favorited, archived, encrypted, temporary (`expiresAt`).
- Ubicación: `group` (opcional) y `folder` (opcional, dentro del grupo).

---

## Notas temporales

- Se crean con `Ctrl+Shift+N`, desde el click-derecho en el botón grande `+` (nueva nota), o con el
  **botón-icono de reloj** (`Timer`) de la columna a su derecha, debajo del botón de nuevo grupo.
- Llevan `expiresAt` en el frontmatter (24h desde su creación; se puede reprogramar, ver abajo).
- El proceso principal **borra automáticamente** las vencidas (también del remoto si hay sync).
  Sin sync, comprueba al arrancar y cada minuto; **con sync, solo justo después de un pull que haya
  ido bien** (para no borrar una nota que otro dispositivo hizo permanente), así que puede borrarse
  unos minutos tarde y, sin conexión, no caduca hasta el siguiente pull correcto.
- En el sidebar se distinguen por un icono de reloj (⏱) junto a la hora.
- Dentro del editor, tras la fecha `Created …` se muestra `Deletes <fecha · hora>` (con
  icono de reloj, en tono de acento) indicando cuándo se autoeliminará.
- **Mini menú de caducidad** (`TempNoteExpiryMenu`): justo después de `Deletes …` hay un chevron
  (`ChevronDown` 11px, `text-accent/50`, sin borde ni fondo; se ilumina a `text-accent` en hover o
  abierto). Abre un popover con el estilo de los menús de la app (cierra con click fuera, Escape o al
  elegir):
  - **"Delete in"** + fila de chips **1h · 8h · 12h · 24h · 48h**: fija `expiresAt = ahora + N h`
    (`notesStore.setNoteExpiry`; puede acortar o alargar, siempre relativo al momento del click).
  - Separador + **"Make permanent"** (icono `TimerOff`): quita `expiresAt` (`makeNotePermanent`) y la
    nota pasa a ser normal: desaparecen el badge del editor y el reloj del sidebar, y vuelve a entrar
    en grafo, related, link picker y sugerencias del chat.
  - Ambas acciones: sin confirmación, bumpean `updated` y solo reescriben `note.md` (la escritura vale
    con notas cifradas; en la UI el menú solo aparece con la nota desbloqueada). Solo están en este mini menú (no en el menú ⋯ del editor, ni
    en el contextual del sidebar, ni en la paleta). Con sync, los demás dispositivos reciben la versión
    nueva antes de poder caducarla (ver `.agents/context/desktop/platform.md` § "Motor de alarmas y notas temporales").
- Las temporales **no entran** en el grafo del cerebro, la vista Related, el link picker de
  secciones ni las sugerencias del chat (filtran por `expiresAt`).

---

## Notas vinculadas (archivos de texto externos)

Abrir un archivo de texto que ya existe (el README de un proyecto, una página de un sitio Docusaurus/Astro…,
o un `config.json`, un `.yaml`, un script, un log) y editarlo **donde está**, sin importarlo ni copiarlo: lo
que escribes se guarda en el archivo original (y aparece en el proyecto y en su historial de Git) y lo que
cambie fuera de NoteFlow aparece en la nota. Diseño e invariantes técnicos: `.agents/context/notes/linked.md` § "Notas vinculadas".

- **Vincular:** click derecho en el `+` grande → **"Link file…"**, o la paleta (`Ctrl+P` → "Link file…"):
  selector nativo (filtros "All files" —por defecto— y "Markdown", varios a la vez). O **arrastrar** uno o
  varios archivos desde el explorador a cualquier parte de la ventana (sale un marco discontinuo "Drop to link
  the file"): un archivo soltado sobre el editor **se vincula**, no se inserta como texto; las imágenes
  arrastradas al editor siguen insertándose como siempre. Solo **archivos de texto** (UTF-8): un binario (PDF,
  imagen, Office…) o un texto en otra codificación se rechaza con un aviso ("Some files could not be linked"
  · "not a text file" / "not UTF-8 text"). Por seguridad solo se vincula lo que el usuario **elige** en el
  selector o **suelta** desde el sistema (nada que la app pida por su cuenta). Si el archivo ya estaba
  vinculado se abre esa nota (no se duplica).
  Tras vincular se abre la nota. La **primera vez** en el dispositivo un aviso explica que se edita en su
  sitio, que los no-Markdown se abren siempre en Modo texto y que es **solo local** (no se sincroniza con
  NoteFlow Cloud ni GitHub, ni se exporta). No se pueden vincular archivos de dentro de la carpeta de notas.
- **Abrir desde el sistema ("Abrir con NoteFlow")**: al instalarla, NoteFlow aparece en **"Abrir con…"** del
  Explorador / Finder / el gestor de archivos para `.md`, `.markdown` y `.txt` (y en la lista de apps
  predeterminadas; nunca se pone como predeterminada por su cuenta). También vale `NoteFlow archivo.md` desde
  una terminal, o "Abrir con → Elegir otra aplicación" con cualquier archivo de texto. La ventana pasa al frente
  y el archivo se abre en el **panel activo** (varios a la vez: el primero ahí y un par más al lado; el resto
  queda en el sidebar), **sin** el aviso del primer vínculo. Se abre como **nota temporal** (como la pestaña de
  vista previa de VS Code): en el sidebar, título en *cursiva* + "temporary"; en la cabecera, "· Temporary" y el
  botón **"Keep in NoteFlow"** (en la sticky, un icono de chincheta). Se va sola —se desvincula; el archivo no
  se toca— al **cerrarla**: abrir otra nota en ese panel, cerrar el panel, su sticky o su ventana de sección, o
  salir/reiniciar la app. **Nunca** con cambios sin guardar o un conflicto: se queda (temporal) hasta que se
  resuelvan, también tras reiniciar. **Editarla no la mantiene**; sí la mantienen "Keep in NoteFlow" y
  organizarla: renombrarla, moverla a un grupo/carpeta, marcarla como favorita, archivarla o arrastrarla en el
  orden manual. Mientras es temporal la IA local no la indexa. Si el archivo ya estaba vinculado, se abre esa
  nota tal cual. Un binario se rechaza con "Some files could not be opened". (No confundir con las notas
  temporales de 24 h.)
- **Markdown o texto plano**: un `.md`/`.markdown` funciona como se describe abajo (Modo markdown, imágenes,
  etiquetas…). **Cualquier otro archivo de texto** (`.json`, `.yaml`, `.txt`, `.py`, `.log`…) es **texto
  plano**: se abre **siempre en Modo texto** (textarea en monoespaciada, byte a byte, un `---` inicial de un
  `.yaml` se ve tal cual) y no hay forma de pasarlo a Modo markdown (sin opción en el menú ⋯ ni en la vista
  de nota; `Ctrl+M` no hace nada), ni barra de formato, menú `/` o fragmentos; no admite imágenes; sus `#`
  no son etiquetas; los previews (hover, vista de nota, cerebro) lo muestran como texto
  preformateado y la columna 3 de la vista de contenido, en su área de texto monoespaciada. Su título por defecto **conserva la extensión** (`config.json`) y en el sidebar lleva un
  icono de archivo de código en vez del de vínculo Markdown. Sin resaltado de sintaxis.
- **Una nota = una sección**: el archivo entero es su única sección, con el nombre del archivo; no se
  pueden añadir, duplicar, renombrar, borrar ni reordenar secciones (sin `+` en el mapa de secciones ni en
  la vista de nota, sin esas opciones en los menús, `Ctrl+T`/`Ctrl+W` no hacen nada). El **título** por
  defecto es el nombre del archivo (sin `.md` en Markdown) y es un **alias local**: editarlo nunca renombra
  el archivo.
- **Cabecera** bajo el título: icono de vínculo, ruta acortada (`…/docs/README.md`; tooltip con la ruta
  completa, click = copiarla), estado (`Up to date`…), "· Local only" (tooltip: no se sincroniza) y tres
  iconos: **Mostrar en carpeta**, **Volver a localizar…** (elige otro archivo y conserva título, grupo,
  favorito…) y **Desvincular**. En la ventana sticky va una barra compacta (nombre del archivo, estado,
  mostrar en carpeta y, en conflicto, las tres opciones). En el sidebar, un icono junto al título (vínculo
  para Markdown, archivo de código para texto plano; gris si todo va bien; ámbar en solo lectura/conflicto;
  rojo si falta o no se puede leer).
- **Modo markdown sin extras** (solo `.md`): abre en Modo markdown pero sin la sintaxis propia de NoteFlow — sin
  subrayado/resaltado (`++`/`==`), sin tableros kanban, sin "Link section" y sin fecha/alarma/importancia
  en las tareas (las casillas `- [ ]` normales sí); lo que el archivo ya tenga de esa sintaxis se ve como
  texto y se conserva tal cual. El **Modo texto** sigue disponible para editar byte a byte (muestra el texto
  exacto del archivo). Abrir la nota o cambiar de modo **nunca** reescribe el archivo; al editar en Modo
  markdown, los bloques que no tocaste conservan su escritura original (un cambio pequeño = un diff pequeño).
  El frontmatter YAML (Docusaurus/Astro) no se muestra y se conserva byte a byte; también el BOM, los
  saltos de línea (CRLF/LF) y si acababa o no en salto de línea. NoteFlow nunca añade nada propio al archivo.
- **Imágenes** (solo `.md`): pegadas o arrastradas se copian a una carpeta `assets/` junto al `.md` (se crea si no
  existe) y se enlazan con ruta relativa (`assets/…png`). Las imágenes relativas que ya tenga el archivo se
  ven también en el editor y en los previews.
- **Integración**: es una nota más — grupos y carpetas, favoritos, archivar, búsqueda, paneles del split,
  ventana de sección, sticky, vista de nota/contenido, cerebro, Related, chat y tools de la IA (que pueden
  editar su contenido, nunca crear secciones). **No aplica:** cifrado, notas temporales de 24 h, export, sync,
  CLI. **Duplicate** crea una nota normal (copia del contenido; sus imágenes relativas se copian dentro de la nota;
  un texto plano se copia como **un bloque de código** con su lenguaje —```` ```json ````—, en Modo texto).
  "Save as template" sí (crear desde la plantilla da una nota normal, con la misma regla). La IA local la
  indexa también si es texto plano; para que un `.json` o un log no meta ruido, **"Hide from AI"**.
- **Desvincular / borrar**: "Delete note" en una vinculada se llama **Unlink** y pide confirmación
  diciendo que el archivo **no se borra ni se toca**; la quita de NoteFlow (se puede volver a vincular).
  Igual desde la multiselección de la vista de contenido (el aviso indica cuántas son vinculadas) y desde
  el chat (`delete_note` solo desvincula).
- **Cambios externos**: si el archivo cambia fuera (otro editor, `git pull`/`checkout`) y la nota no tiene
  ediciones sin guardar, se recarga sola en todas las ventanas. Si las tiene, **conflicto**: banner ámbar
  "Changed outside NoteFlow" con **Reload** (descarta lo mío y toma el disco), **Keep my version**
  (sobrescribe el archivo, con confirmación) y **Compare…** (modal con las dos versiones lado a lado —
  "On disk" / "Mine" — y una pestaña para editar un resultado combinado y guardarlo). Mientras dure, no se
  escribe nada en el archivo (lo que escribas se queda en NoteFlow).
- **Estados**: al arrancar, **"Checking the file…"** unos instantes (se ve el último contenido conocido, en
  solo lectura, mientras se lee el archivo; la app no espera a una unidad de red lenta para abrirse); archivo
  **no encontrado** (movido/borrado: se ve su último contenido en solo lectura con "Locate file…"; si vuelve a
  aparecer en la misma ruta, vuelve a la normalidad), **solo lectura** (sin permiso de escritura), **no se
  puede leer** (más de 2 MB —también para texto plano y logs—, no es UTF-8 válido, pasó a ser binario,
  permisos): siempre en solo lectura con un aviso. Un texto plano con saltos de línea antiguos de Mac (solo
  CR) se ve, pero en **solo lectura** ("Read-only file") para no reescribirlos. Se re-evalúa
  al volver a la ventana. El estado se refleja en el icono del sidebar.
- **Cambios sin guardar**: si escribiste algo que aún no está en el archivo (el archivo pasó a solo lectura o
  desapareció justo entonces, o hay un conflicto), la cabecera dice **"Unsaved changes"** (nunca "Up to date")
  y el icono del sidebar se pone ámbar. Esos cambios no se pierden: se guardan aparte en el equipo (también
  si cierras la app) y se escriben solos en cuanto el archivo se pueda escribir; si el archivo cambió
  entretanto, sale el conflicto para que elijas. El aviso dice la causa (solo lectura, demasiado grande…) y
  ofrece **"Discard my changes"** (con confirmación) para volver al contenido del archivo. Si usas "Volver a
  localizar…" con cambios sin guardar, no se pierden: salen como conflicto con el archivo nuevo.
- **Orden manual**: una nota vinculada se puede reordenar entre las demás de su grupo/carpeta; ese orden se
  guarda solo en este equipo (los demás nunca ven la nota ni su id).
- **Limitaciones**: el "deshacer" de las ediciones del chat no está disponible en notas vinculadas; un
  archivo con saltos de línea mezclados se normaliza al predominante en la primera edición.

---

## Atrás / Adelante (navegación tipo navegador)

- Los **botones laterales del ratón** (atrás/adelante), `Alt+←/→` en Windows/Linux y `⌘[` / `⌘]` en
  macOS recorren las ubicaciones visitadas en la ventana principal: notas abiertas en el editor, la
  **vista de nota**, la **vista de contenido** (con su lugar: todo, favoritas, un grupo o carpeta) y
  la **vista cerebro**. Adelante deshace el Atrás; navegar a algo nuevo tras un Atrás descarta lo
  que había delante. Hasta 50 entradas.
- Cambiar de pestaña dentro de la misma nota no añade un paso: Atrás vuelve a la nota anterior **en
  la sección donde la dejaste**.
- Con paneles en paralelo, el historial sigue al **panel activo**: Atrás cambia la nota de ese panel
  (o enfoca el panel que ya la muestra) y deja los demás como están.
- Las notas borradas desaparecen del historial; las cifradas bloqueadas se saltan.
- Con un diálogo, la paleta, Ajustes o un menú/menú contextual abierto no navega (no cambia la nota
  por debajo).
- Los atajos de teclado funcionan también con el cursor dentro del editor. Dentro de una tabla
  `Alt+←/→` sigue siendo mover columna. Las ventanas de sección, sticky y chat no
  tienen historial (los botones del ratón no hacen nada allí).

## Vista en paralelo (split)

- `Ctrl+Click` sobre una nota, o "Open alongside" en el menú contextual, abre una **segunda nota
  lado a lado** en el área del editor. Si la nota ya está en un panel, lo enfoca (no la duplica).
- **Dos secciones de la MISMA nota a la vez:** `Ctrl/Cmd+Click` sobre un **tag de sección** (sidebar)
  o "Open alongside" en el menú contextual de la sección abre un **panel nuevo en esa
  sección**, aunque la nota ya esté abierta en otro panel. Si ya hay un panel exactamente en esa
  nota+sección, lo enfoca. Cada panel tiene sus pestañas y recuerda su propia sección; se editan a
  la vez sin pisarse (cada guardado solo toca la sección que edita ese panel).
- Con varios paneles de la misma nota, la cabecera del panel muestra **"Nota · Sección"**.
- Paneles reordenables (asa "Drag"), redimensionables por el borde y cerrables (✕). Borrar en un
  panel la sección que otro tiene abierta hace que ese otro caiga a la primera sección.
- Permite comparar o trabajar con dos notas a la vez sin abrir ventanas sticky.

## Abrir sección en otra ventana

- Menú contextual de una **sección** → "Open in New Window", o paleta de comandos → "Open section in
  new window" (actúa sobre la sección del panel activo). No está en el menú ⋯ del editor. El menú
  contextual de una **nota** también lo ofrece (en la sección en que se abriría la nota).
- **Arrastrar una nota fuera de la ventana** (desde la barra lateral o la vista de todo el contenido) y
  soltarla fuera de NoteFlow abre esa nota en ventana nueva, **cerca del punto donde se soltó** (en la
  sección en que se abriría la nota). Soltarla dentro sigue igual (sobre el editor → en paralelo). No
  hace nada si otra app acepta el drop (p. ej. un editor de texto que inserta el id), con varias notas
  seleccionadas a la vez ni con notas cifradas.
- **No disponible para notas cifradas** (se edita en la ventana principal). Si una ventana ya abierta
  muestra una nota que se cifra después, pasa a solo lectura (pide la contraseña para verla).
- Abre una ventana **solo-editor** (sin sidebar): barra de título propia con "Nota · Sección" y
  minimizar/maximizar/cerrar; normal (NO siempre encima), redimensionable. Muestra el editor completo
  de la nota (pestañas incluidas) abierto en esa sección; puedes cambiar de sección dentro.
- Se pueden abrir varias. Reabrir la sección que una ventana ya muestra la enfoca en vez de duplicarla.
- Cerrarla la destruye (no va al tray). Los cambios se sincronizan en vivo en ambos sentidos con la
  ventana principal (y con otras ventanas/stickies).
- Atajos dentro: `Ctrl+T/W` (sección nueva/borrar), `Ctrl+M` (modo texto/markdown), `Ctrl+F` (buscar), `Ctrl+S/G`
  (sticky), `Ctrl+Tab`. No tiene paleta ni `Ctrl+N`.

---

## Secciones dentro de una nota

Cada nota puede tener múltiples secciones independientes. Sus pestañas forman un **mapa de
secciones**: un único bloque de celdas que, cuando no caben en una fila, **baja de fila** como los
salientes de un archivador (sin scroll horizontal):

```
╭─────────┬──────────────────┬───────────────────┬────────╮
│ Note   ◥│ Tasks this week ◥│ ▓Questions▓▓▓▓▓ ⌄ │ Ideas ◥│   │ [⊞] [⭐] [⋯]
├─────────┴──┬───────────────┼────────┬──────────┴──┬─────┤
│ Meeting   ◥│ Backlog      ◥│ +3 more│      +      │
╰────────────┴───────────────┴────────┴─────────────╯
```

- **Cómo se ve:** celdas de 28 px separadas por juntas finas (se ve el fondo del editor), solo las
  esquinas exteriores del bloque redondeadas. Cada fila se reparte para llenar el ancho. La pestaña
  **activa** va en **sólido** con el color de su sección, en negrita, con el título (hasta ~340 px) y un
  **chevron `⌄`** a la derecha que abre el menú de la sección (el mismo del click derecho). Las
  inactivas son neutras con una **"esquina doblada"** (triangulito arriba a la derecha) del color de
  su sección, que crece al pasar el ratón; su título se corta con `…` si no cabe. El color del texto
  de la activa se elige solo para que se lea bien en cualquier tema (claro u oscuro). Al cambiar de
  pestaña, la fila se reparte con una animación suave (sin animación si el sistema pide reducir el
  movimiento).
- **Tope de 3 filas:** con muchas secciones, las que no caben en tres filas se agrupan en una celda
  **`+N more`**; al pulsarla se despliega el mapa entero y aparece **`Show less`** al final para
  volver a plegarlo (se pliega solo al cambiar de nota). La sección activa **nunca queda oculta**: si
  estaba entre las plegadas, se muestra en el último hueco visible (sin cambiar el orden real).
- Las acciones de la nota quedan a la derecha del mapa, alineadas con su primera fila:

(`⊞` = note overview · `⭐` = favorito · `⋯` = menú de sección: modo texto/markdown, copiar,
**guardar como plantilla**, **exportar nota**, sticky, **ocultar a la IA**, archivar, cifrar, borrar nota.
"Make permanent" ya no está aquí: vive en el mini menú junto a `Deletes …` de las temporales)

- **Exportar nota** (`Export note…`, icono `Share`): abre el popup de exportación (el mismo de
  Ajustes / paleta, evento `noteflow:open-export`) con **esa nota ya preseleccionada** — con
  `detail: { noteId }` el popup preselecciona esa nota en vez de la activa, y la lista aunque esté
  archivada. También en el menú contextual de nota (right-click en el sidebar). Oculto si la nota está
  cifrada y bloqueada.

- **Agregar**: `Ctrl+T` o la celda `+` (la última del mapa).
- **Renombrar**: doble-click en el tab, o `Rename section` en su click derecho / chevron → el tab se
  convierte en un input inline (teñido con el color de la sección): Enter (o perder el foco) guarda, Esc cancela; ambos devuelven el foco al editor.
  Mientras se escribe, los atajos de la app (`Ctrl+T/W/M/F/S/G`, `Ctrl+Tab`…) no se disparan.
- **Click derecho en un tab** → el **menú contextual de sección** junto al cursor (el mismo
  `NoteContextMenu` que el click derecho sobre un tag de sección en el sidebar / vistas; ver
  "Menú contextual" más abajo), con además **Rename section**. Duplicar y borrar actúan sobre el
  editor: la copia queda activa en ese panel y el borrado ofrece **Undo**. Se cierra con click fuera o
  Esc; al cerrarlo sin que nada se lleve el foco, el foco vuelve al editor. En una ventana de sección
  se ocultan `Note overview` y `Open alongside`.
- **Duplicar**: `Duplicate section` (click derecho en el tab o en un tag de sección)
  crea una copia con id nuevo, mismo contenido, mismo modo (texto/markdown) y mismo flag "oculta a la IA",
  llamada `"<nombre> (copy)"` / `"<nombre> (copia)"` según el idioma de la UI, **justo a la derecha** de
  la original, y la deja activa (`notesStore.duplicateSection`). No se ofrece con la nota cifrada y
  bloqueada.
- **Reordenar**: drag & drop los tabs. La pestaña arrastrada deja su hueco y una barra del color de
  acento marca en qué junta caerá. Si el mapa estaba plegado (`+N more`), se despliega al empezar a
  arrastrar para poder soltar en cualquier sitio; tras soltar se queda desplegado (si cancelas el
  arrastre, se vuelve a plegar).
- **Eliminar**: `Ctrl+W` o `Delete section` en el menú de la sección (click derecho o chevron); no se
  puede si es la única sección.
- **Navegar**: `Ctrl+Tab` / `Ctrl+Shift+Tab` (siguiente / anterior).
- **Renombrar con `F2`**: en el editor renombra la sección activa (también con el cursor en el cuerpo, rich o
  texto; no desde el título ni otro campo); con el foco en una pestaña del mapa, esa pestaña. Desde un tag de
  sección del sidebar con el foco, abre esa sección y entra en su renombrado inline. No en nota vinculada
  (su sección se llama como el fichero) ni en nota cifrada bloqueada.
- **Sticky**: `Open as sticky note` (menú `⋯` o menú de la sección) abre la sección en ventana flotante.
- **Color de sección**: desde el menú contextual de sección (tab del editor o tag de sección) se puede
  asignar un color a una sección por su nombre: los 8 del tema o un **color libre** (swatch con
  degradado → selector nativo del SO); "Auto" vuelve al color por nombre. Se aplica a los tags de
  sección en el sidebar y a las pestañas del editor. Se guarda en `section-colors.json` (sincronizado).
- **Ocultar a la IA** (`Hide from AI`): marca una sección como invisible para la IA. Una sección
  oculta **nunca** se indexa ni aparece en el chat, en "Related notes", en el grafo del cerebro ni en
  las tools del agente — la IA actúa como si no existiera (el resto de la app la trata con normalidad).
  Disponible en el **menú `⋯` del editor** (sección activa) y en el **click derecho sobre un tag de
  sección** (sidebar, vista de contenido y tarjetas de la vista de nota). Las secciones ocultas muestran
  un icono `EyeOff` (pestaña del editor, tags del sidebar, cabecera y pie de la tarjeta en la vista de nota); `Show to AI` lo
  revierte (re-indexa la sección). Útil para datos sensibles o ruido que no quieres que el modelo use.

Las secciones aparecen como pequeños tags en la tarjeta de la nota y son clickeables para
navegar directamente a esa sección.

> **Dos menús contextuales (mismo componente `NoteContextMenu`, distinto contenido según el
> objetivo):** el click derecho **sobre la nota** (en zona sin sección) muestra las acciones de
> nivel-nota (favorito, duplicar, exportar, archivar, mover a grupo/carpeta, sticky, abrir en paralelo,
> abrir en ventana nueva, borrar nota); el click derecho **sobre un tag de sección** (o sobre un **tab
> del editor**) muestra solo lo propio de la sección (abrir la sección en paralelo, color de sección,
> ocultar a la IA, abrir como sticky, abrir en ventana nueva) más unas pocas comunes (note overview,
> y **borrar sección** — o borrar nota si es la única sección). El componente
> distingue por el campo `sectionId` del request (`null` = nota).

---

## Previsualización de sección al hover

Cualquier elemento que **navega a una sección concreta** muestra, al pasar el ratón, una
**tarjeta flotante con una previsualización** de esa sección — con el mismo aspecto que una tarjeta
de la [vista de nota](#vista-de-nota-note-overview) pero apaisada (más ancha que alta, siempre del
mismo tamaño): cabecera con el **nombre de la sección en su color** y, a la derecha, el **título de la
nota** atenuado; la esquina doblada del color; el contenido real a tamaño de lectura con la fuente del
editor, recortado con fade; y el pie con palabras/tareas y las marcas "Text" / "Hidden from AI".
Permite ojear el contenido sin navegar.

**Dónde aparece:**
- **Sidebar** → celdas de sección de cada nota (mapa abierto, despliegue flotante, búsqueda o fila
  con scroll), salvo la sección abierta.
- **Vista de contenido** → celdas de sección de cada nota; **peek de grupo colapsado** → sus celdas.
- **Editor** → pestañas de sección (excepto la sección activa, que ya estás viendo).
- **Paneles de IA** (Related / Chat) → resultados que apuntan a una sección.

**Comportamiento:**
- Aparece tras un breve retardo (~380 ms) para no parpadear al barrer varias pestañas, con una
  entrada sutil (fundido + desliza unos px de izquierda a derecha, ~140 ms; solo fundido con
  "reducir movimiento" del sistema).
- **Posición:** en sidebar/grupos/editor cuelga con su esquina superior izquierda **junto al
  cursor** (hacia abajo-derecha), para no tapar el contenido a la derecha del ratón; en los
  paneles de IA sale al lado del elemento. Se voltea/recoloca si no cabe en pantalla.
- Se cierra al **quitar el ratón** o con **cualquier click**.
- Secciones **vacías** muestran "Empty section · click to write"; secciones de notas **cifradas y bloqueadas** no
  se previsualizan (no hay contenido en memoria).
- Las **imágenes pegadas** se ven como miniatura (alto máx. 120 px, respetando el ancho al que se
  redimensionaron), igual que en las celdas de la vista de nota; nunca su base64. En secciones en
  modo texto se ven como `![alt]([image])`, como en el propio textarea.

> En la **vista cerebro** la interacción es distinta (click en vez de hover): ver esa sección.

---
