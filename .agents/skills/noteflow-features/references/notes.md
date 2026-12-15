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

- `Ctrl+N` → nota nueva instantánea. `Ctrl+Shift+N` → **nota temporal** (se autoelimina en 24 h).
- Botón grande **`+`** (solo icono) en el sidebar, bajo el buscador. A su derecha, dos botones-icono
  apilados: **nuevo grupo** y **nota temporal**. **Clic derecho** sobre el `+` → **"From template"**
  (submenú con las plantillas guardadas; vacío, explica cómo guardar una), "Temporary note (24h)"
  y **"Link file…"** (§ "Notas vinculadas (archivos de texto externos)").
- Desde el tray (menú o `New Note`), la paleta y el *New note* de un grupo o carpeta.

### Organizar

- **Favorites** → aparece en la sección "favorites" arriba del sidebar y **sigue visible en su grupo**.
  Se alterna desde el menú contextual o la ⭐ del editor.
- **Drag-to-reorder** → arrastrar una nota dentro de su contexto (favorites, grupo, carpeta o sin
  grupo) fija un orden manual; una línea marca dónde caerá. Se guarda en `note-order.json` y se
  sincroniza.
- **Drag-to-move** → soltar una nota sobre **otro grupo** (cabecera o cuerpo) la lleva a la raíz de ese
  grupo; sobre una **carpeta**, a esa carpeta. Mientras se arrastra, el destino se resalta (su guía a
  pleno color, el resto de la lista atenuado y un hueco **"Drop in {nombre}"** al final de su lista si la
  nota no está ya ahí). Un grupo o carpeta **plegado** se abre solo tras un momento encima. Reordenar y
  mover conviven en el mismo gesto.
- **Archive** → se oculta de la lista (toggle "Show archived" en el menú ⋯ del footer).
- **Duplicate** → copia completa con todas sus secciones, en el mismo grupo y carpeta.
- **Open alongside** → abre la nota en paralelo (§ "Vista en paralelo (split)").
- **Delete** → con confirmación.

### Propiedades de una nota

- **Título** editable (auto-save); por defecto `DD/MM/YYYY`. **Enter** en el título lo confirma y lleva
  el foco al principio del cuerpo de la sección activa (no actúa durante composición IME ni con
  modificadores).
- Una nota **recién creada** (`+`, `Ctrl+N`, temporal, *Duplicate*, *New note* de grupo/carpeta,
  paleta, tray) se abre con el **título enfocado y seleccionado** para escribir el nombre encima; el
  cuerpo no se autoenfoca. Las creadas desde plantilla o desde el perfil de IA, no. Abrir una nota
  existente enfoca el cuerpo. Detalle: `.agents/context/editor/editing.md`.
- **Tags:** se extraen del contenido con `#nombre`.
- **Fechas:** `created` y `updated` automáticos; cada **sección** guarda además su propio `created` (las
  que no lo tienen muestran el de la nota). Bajo el título, el editor muestra `<fecha · hora>`
  de la **sección activa** (en split, la de cada panel; «Created» queda en el tooltip) y, si la nota
  tiene grupo, `· ● <grupo>` con su color; no se muestra la fecha de edición.
- **Estado:** favorited, archived, encrypted, temporary (`expiresAt`). **Ubicación:** `group` y `folder`
  (dentro del grupo), ambos opcionales.

---

## Notas temporales

- Se crean con `Ctrl+Shift+N`, el clic derecho en el `+` o el botón-icono de reloj junto a él.
- Llevan `expiresAt` en el frontmatter (24 h desde su creación, reprogramable).
- El proceso principal **borra las vencidas** (también del remoto si hay sync). Sin sync, al arrancar y
  cada minuto; **con sync, solo justo después de un pull que haya ido bien**, para no borrar una nota
  que otro dispositivo hizo permanente. Por eso puede borrarse unos minutos tarde y, sin conexión, no
  caduca hasta el siguiente pull correcto. Detalle: `.agents/context/desktop/platform.md` § "Motor de
  alarmas y notas temporales".
- Se distinguen por un reloj (⏱) junto a la hora en el sidebar y, en el editor, por `· ⏱ Deletes
  <fecha · hora>` al final de la línea bajo el título (tras la fecha y, si hay grupo, `· ● <grupo>`).
- **No entran** en el grafo del cerebro, la vista Related, el link picker de secciones ni las
  sugerencias del chat.

### Mini menú de caducidad

Un chevron discreto justo después de `Deletes …` abre un popover (cierra con clic fuera, `Esc` o al
elegir):

- **"Delete in"** + chips **1h · 8h · 12h · 24h · 48h**: fija la caducidad a *ahora + N h* (puede
  acortarla o alargarla).
- **"Make permanent"**: quita `expiresAt` y la nota pasa a ser normal (vuelve a entrar en grafo,
  Related, link picker y chat).

Ninguna de las dos pide confirmación; ambas actualizan `updated`. Solo están en este menú (no en el ⋯
del editor, el contextual del sidebar ni la paleta) y solo con la nota desbloqueada.

---

## Notas vinculadas (archivos de texto externos)

Abrir un archivo de texto que ya existe (el README de un proyecto, una página de Docusaurus/Astro, un
`config.json`, un `.yaml`, un script, un log) y editarlo **donde está**, sin importarlo ni copiarlo: lo
que escribes se guarda en el archivo original (y aparece en su historial de Git) y lo que cambie fuera
aparece en la nota. Diseño e invariantes técnicos: `.agents/context/notes/linked.md`.

### Vincular

- Clic derecho en el `+` → **"Link file…"**, o la paleta → "Link file…": selector nativo (varios a la
  vez). O **arrastrar** archivos desde el explorador a cualquier parte de la ventana (marco "Drop to link
  the file"): un archivo soltado sobre el editor **se vincula**, no se inserta como texto; las imágenes
  arrastradas al editor se siguen insertando.
- Solo **archivos de texto UTF-8**: un binario o un texto en otra codificación se rechaza con un aviso.
  Por seguridad solo se vincula lo que el usuario **elige** o **suelta** (nada que la app pida por su
  cuenta). No se pueden vincular archivos de dentro de la carpeta de notas. Si ya estaba vinculado, se
  abre esa nota (no se duplica).
- La **primera vez** en el dispositivo, un aviso explica que se edita en su sitio, que los no-Markdown se
  abren siempre en Modo texto y que es **solo local** (no se sincroniza ni se exporta).

### Abrir desde el sistema ("Abrir con NoteFlow")

- NoteFlow aparece en **"Abrir con…"** del explorador de archivos para `.md`, `.markdown` y `.txt`
  (nunca se pone como predeterminada por su cuenta). También vale `NoteFlow archivo.md` desde una
  terminal, o "Elegir otra aplicación" con cualquier archivo de texto. Un **`.noteflow`** se **importa** en
  vez de vincularse (`.agents/skills/noteflow-features/references/sync-account.md`
  § "Exportar / Importar notas").
- La ventana pasa al frente y el archivo se abre en el **panel activo** (con varios: el primero ahí, un
  par más al lado y el resto en el sidebar), **sin** el aviso del primer vínculo.
- Se abre como **nota temporal**, como la pestaña de vista previa de VS Code (título en cursiva +
  "temporary" en el sidebar; "· Temporary" y el botón **"Keep in NoteFlow"** en la cabecera). Se va sola
  (se desvincula; el archivo no se toca) al **cerrarla**: abrir otra nota en ese panel, cerrar el panel,
  su sticky o su ventana de sección, o salir de la app. **Nunca** con cambios sin guardar o un conflicto:
  se queda hasta que se resuelvan, también tras reiniciar.
- **Editarla no la mantiene**; sí "Keep in NoteFlow" y organizarla (renombrarla, moverla, marcarla
  favorita, archivarla o reordenarla). Mientras es temporal la IA local no la indexa. No confundir con
  las notas temporales de 24 h.

### Markdown o texto plano

- Un `.md`/`.markdown` funciona como una nota Markdown (Modo markdown, imágenes, etiquetas…).
- **Cualquier otro archivo de texto** (`.json`, `.yaml`, `.txt`, `.py`, `.log`…) es **texto plano**: se
  abre **siempre en Modo texto**, byte a byte, sin forma de pasarlo a Modo markdown (`Ctrl+M` no hace
  nada), sin barra de formato, menú `/`, fragmentos ni imágenes; sus `#` no son etiquetas y los previews
  lo muestran como texto preformateado. Su título por defecto **conserva la extensión** y en el sidebar
  lleva un icono de archivo de código. Sin resaltado de sintaxis.

### Una nota = una sección

El archivo entero es su única sección, con el nombre del archivo: no se pueden añadir, duplicar,
renombrar, borrar ni reordenar secciones (`Ctrl+T`/`Ctrl+W` no hacen nada). El **título** por defecto es
el nombre del archivo (sin `.md` en Markdown) y es un **alias local**: editarlo nunca renombra el
archivo.

### Cabecera e icono del sidebar

- Bajo el título: ruta acortada (tooltip con la completa; clic = copiarla), estado (`Up to date`…),
  "· Local only" y tres iconos: **Mostrar en carpeta**, **Volver a localizar…** (elige otro archivo y
  conserva título, grupo, favorito…) y **Desvincular**. La sticky lleva una barra compacta (nombre,
  estado, mostrar en carpeta y, en conflicto, sus tres opciones).
- En el sidebar, un icono junto al título: gris si todo va bien, ámbar en solo lectura o conflicto, rojo
  si falta o no se puede leer.

### Modo markdown sin extras

- Solo `.md`: abre en Modo markdown pero **sin la sintaxis propia de NoteFlow** (subrayado/resaltado,
  kanban, "Link section", fecha/alarma/importancia en tareas); lo que el archivo ya tenga de esa sintaxis
  se ve como texto y se conserva. El Modo texto sigue disponible para editar byte a byte.
- Abrir la nota o cambiar de modo **nunca** reescribe el archivo; al editar, los bloques que no tocaste
  conservan su escritura original (un cambio pequeño = un diff pequeño). El frontmatter YAML no se
  muestra y se conserva byte a byte, igual que el BOM, los saltos de línea y el salto final. NoteFlow
  nunca añade nada propio al archivo.
- **Imágenes** (solo `.md`): pegadas o arrastradas se copian a `assets/` junto al `.md` y se enlazan con
  ruta relativa; las imágenes relativas que ya tenga el archivo se ven en el editor y en los previews.

### Integración con el resto de la app

- Es una nota más: grupos y carpetas, favoritos, archivar, búsqueda, split, ventana de sección, sticky,
  vistas, cerebro, Related, chat y tools de la IA (que pueden editar su contenido, nunca crear secciones).
- **No aplica:** cifrado, notas temporales de 24 h, export, sync ni CLI.
- **Duplicate** y "Save as template" crean una nota normal (las imágenes relativas se copian dentro; un
  texto plano se copia como **un bloque de código** con su lenguaje, en Modo texto).
- La IA local la indexa también si es texto plano; para que un `.json` o un log no meta ruido, **"Hide
  from AI"**.
- **Orden manual:** se puede reordenar entre las demás de su grupo/carpeta; ese orden se guarda solo en
  este equipo (los demás nunca ven la nota ni su id).

### Desvincular

"Delete note" en una vinculada se llama **Unlink** y pide confirmación diciendo que el archivo **no se
borra ni se toca**. Igual desde la multiselección de la vista de contenido (el aviso dice cuántas son
vinculadas) y desde el chat (`delete_note` solo desvincula).

### Cambios externos y conflictos

- Si el archivo cambia fuera (otro editor, `git pull`/`checkout`) y la nota no tiene ediciones sin
  guardar, se recarga sola en todas las ventanas.
- Si las tiene, **conflicto**: banner "Changed outside NoteFlow" con **Reload** (toma el disco), **Keep
  my version** (sobrescribe el archivo, con confirmación) y **Compare…** (las dos versiones lado a lado y
  una pestaña para editar y guardar un resultado combinado). Mientras dura, no se escribe nada en el
  archivo.

### Estados del archivo

- Al arrancar, **"Checking the file…"** unos instantes (último contenido conocido, en solo lectura): la
  app no espera a una unidad de red lenta para abrirse.
- **No encontrado** (movido/borrado): último contenido en solo lectura con "Locate file…"; si vuelve a
  aparecer en la misma ruta, vuelve a la normalidad.
- **Solo lectura** (sin permiso de escritura) y **no se puede leer** (más de 2 MB, no es UTF-8 válido,
  pasó a ser binario, permisos): solo lectura con aviso. Un texto plano con saltos de línea solo CR se
  ve en solo lectura para no reescribirlos.
- Se re-evalúa al volver a la ventana y se refleja en el icono del sidebar.

### Cambios sin guardar

- Si escribiste algo que aún no está en el archivo (pasó a solo lectura, desapareció o hay conflicto),
  la cabecera dice **"Unsaved changes"** (nunca "Up to date") y el icono se pone ámbar.
- Esos cambios **no se pierden**: se guardan aparte en el equipo (también si cierras la app) y se
  escriben solos en cuanto el archivo se pueda escribir; si el archivo cambió entretanto, sale el
  conflicto. El aviso dice la causa y ofrece **"Discard my changes"** (con confirmación). "Volver a
  localizar…" con cambios sin guardar los presenta como conflicto con el archivo nuevo.

### Limitaciones

El "deshacer" de las ediciones del chat no está disponible en notas vinculadas; un archivo con saltos de
línea mezclados se normaliza al predominante en la primera edición.

---

## Atrás / Adelante (navegación tipo navegador)

- Los **botones laterales del ratón**, `Alt+←/→` (Windows/Linux) y `⌘[` / `⌘]` (macOS) recorren las
  ubicaciones visitadas en la ventana principal: notas en el editor, la **vista de nota**, la **vista de
  contenido** (con su lugar) y la **vista cerebro**. Como un navegador: navegar a algo nuevo tras un
  Atrás descarta lo que había delante.
- Cambiar de pestaña dentro de la misma nota no añade un paso: Atrás vuelve a la nota anterior **en la
  sección donde la dejaste**.
- Con paneles en paralelo, el historial sigue al **panel activo**: Atrás cambia la nota de ese panel (o
  enfoca el panel que ya la muestra) y deja los demás como están.
- Las notas borradas desaparecen del historial; las cifradas bloqueadas se saltan.
- Con un diálogo, la paleta, Ajustes o un menú abierto no navega (no cambia la nota por debajo).
- Los atajos funcionan con el cursor dentro del editor, salvo en una tabla, donde `Alt+←/→` mueve la
  columna. Las ventanas de sección, sticky y chat no tienen historial.

## Vista en paralelo (split)

- `Ctrl+Click` sobre una nota, o "Open alongside" en su menú contextual, abre una **segunda nota lado a
  lado**. Si la nota ya está en un panel, lo enfoca (no la duplica).
- **Dos secciones de la misma nota a la vez:** `Ctrl/Cmd+Click` sobre un tag de sección, o "Open
  alongside" en el menú de la sección, abre un **panel nuevo en esa sección** aunque la nota ya esté
  abierta (si ya hay un panel en esa nota+sección, lo enfoca). Cada panel recuerda su sección y se
  editan a la vez sin pisarse: cada guardado solo toca la sección de su panel. La cabecera del panel
  muestra entonces **"Nota · Sección"**.
- Paneles reordenables, redimensionables y cerrables. Borrar en un panel la sección que otro tiene
  abierta hace que ese otro caiga a la primera sección.

## Abrir sección en otra ventana

- Menú contextual de una **sección** → "Open in New Window", o la paleta → "Open section in new window"
  (sección del panel activo). El menú de una **nota** también lo ofrece (en la sección en que se
  abriría la nota). No está en el menú ⋯ del editor.
- **Arrastrar una nota fuera de la ventana** (sidebar o vista de contenido) y soltarla fuera de NoteFlow
  la abre en ventana nueva **cerca del punto donde se soltó**. No hace nada si otra app acepta el drop,
  con varias notas seleccionadas ni con notas cifradas.
- **No disponible para notas cifradas** (se editan en la ventana principal). Si una ventana abierta
  muestra una nota que se cifra después, pasa a solo lectura.
- Es una ventana **solo-editor** (sin sidebar): barra de título propia con "Nota · Sección", normal (no
  siempre encima) y redimensionable, con el editor completo de la nota (pestañas incluidas).
- Se pueden abrir varias; reabrir la sección que una ya muestra la enfoca. Cerrarla la destruye (no va
  al tray). Los cambios se sincronizan en vivo con la ventana principal y con otras ventanas/stickies.
- Atajos dentro: `Ctrl+T/W`, `Ctrl+M`, `Ctrl+F`, `Ctrl+S/G` (sticky), `Ctrl+Tab`. No tiene paleta ni
  `Ctrl+N`.

---

## Secciones dentro de una nota

Cada nota puede tener varias secciones independientes. Sus pestañas forman un **mapa de secciones**: un
único bloque de celdas que, cuando no caben en una fila, **baja de fila** como los salientes de un
archivador (sin scroll horizontal):

```
╭─────────┬──────────────────┬───────────────────┬────────╮
│ Note   ◥│ Tasks this week ◥│ ▓Questions▓▓▓▓▓ ⌄ │ Ideas ◥│   │ [⊞] [⭐] [⋯]
├─────────┴──┬───────────────┼────────┬──────────┴──┬─────┤
│ Meeting   ◥│ Backlog      ◥│ +3 more│      +      │
╰────────────┴───────────────┴────────┴─────────────╯
```

### Cómo se ve el mapa

- Celdas separadas por juntas finas; cada fila se reparte para llenar el ancho. La pestaña **activa** va
  en **sólido** con el color de su sección y un **chevron `⌄`** que abre el menú de la sección. Las
  inactivas son neutras con una **esquina doblada** del color de su sección. El color del texto de la
  activa se elige para que se lea en cualquier tema.
- **Tope de 3 filas:** las que no caben se agrupan en **`+N more`**, que despliega el mapa entero (con
  **`Show less`** para volver; se pliega solo al cambiar de nota). La sección activa **nunca queda
  oculta**: si estaba entre las plegadas, se muestra en el último hueco visible sin cambiar el orden
  real.
- Al cambiar de pestaña la fila se reparte con una animación suave (sin ella con reducir movimiento).
- A la derecha, alineadas con la primera fila, las acciones de la nota: `⊞` (vista de nota), `⭐`
  (favorito) y `⋯` (menú: modo texto/markdown, copiar, guardar como plantilla, **exportar nota**,
  sticky, ocultar a la IA, archivar, cifrar, borrar nota).
- **Exportar nota** abre el popup de exportación con **esa nota preseleccionada** (aunque esté
  archivada); también en el menú contextual de la nota. Oculto con la nota cifrada y bloqueada.

### Operaciones con secciones

- **Agregar:** `Ctrl+T` o la celda `+` (la última del mapa).
- **Renombrar:** doble clic en la pestaña, `F2` o `Rename section` en su menú → input en la propia
  pestaña (Enter o perder el foco guarda, Esc cancela; ambos devuelven el foco al editor; mientras se
  escribe no se disparan los atajos de la app). `F2` renombra la sección activa también con el cursor en
  el cuerpo (no desde el título ni otro campo), y desde un tag de sección del sidebar abre esa sección
  en su renombrado. No en nota vinculada ni en nota cifrada bloqueada.
- **Duplicar:** `Duplicate section` crea una copia (mismo contenido, modo y flag de IA) llamada
  `"<nombre> (copy)"` / `"(copia)"` según el idioma de la UI, **justo a la derecha** de la original, y la
  deja activa. No con la nota cifrada y bloqueada.
- **Reordenar:** arrastrar las pestañas; una barra de acento marca la junta de destino. Si el mapa
  estaba plegado, se despliega al empezar a arrastrar y se queda así tras soltar (se vuelve a plegar si
  cancelas).
- **Eliminar:** `Ctrl+W` o `Delete section` en su menú (con **Undo**); no se puede si es la única.
- **Navegar:** `Ctrl+Tab` / `Ctrl+Shift+Tab`. Al cambiar de sección con la anterior desplazada, la nueva aparece a
  esa altura y sube sola al principio con scroll suave (como en las notas de la web; también en stickies).
- **Sticky:** `Open as sticky note` (menú `⋯` o de la sección) abre la sección en ventana flotante.

### Menú contextual de una pestaña

Clic derecho en una pestaña (o su chevron) abre junto al cursor el **mismo menú de sección** que el clic
derecho sobre un tag de sección del sidebar o las vistas, con además **Rename section**. Duplicar y
borrar actúan sobre el editor: la copia queda activa en ese panel y el borrado ofrece **Undo**. Al
cerrarlo sin que nada se lleve el foco, el foco vuelve al editor. En una ventana de sección se ocultan
`Note overview` y `Open alongside`. Contenido de los menús de nota y de sección:
[interface.md](interface.md#menú-contextual-right-click-en-nota-del-sidebar).

### Color de sección

Desde el menú de sección se asigna un color a una sección **por su nombre**: los 8 del tema o un color
libre (selector nativo del SO); "Auto" vuelve al color por nombre. Se aplica a los tags de sección del
sidebar y a las pestañas. Se guarda en `section-colors.json` (sincronizado).

### Ocultar a la IA

`Hide from AI` marca una sección como invisible para la IA: **nunca** se indexa ni aparece en el chat,
en "Related notes", en el grafo del cerebro ni en las tools del agente; el resto de la app la trata con
normalidad. Está en el menú `⋯` del editor (sección activa) y en el clic derecho sobre un tag de sección
(sidebar, vista de contenido, vista de nota). Las secciones ocultas muestran un ojo tachado; `Show to
AI` lo revierte y vuelve a indexarla. Sirve para datos sensibles o ruido que el modelo no debe usar.

---

## Previsualización de sección al hover

Cualquier elemento que **navega a una sección concreta** muestra al pasar el ratón una **tarjeta
flotante** con una previsualización de esa sección, con el aspecto de una tarjeta de la
[vista de nota](views.md#vista-de-nota-note-overview) pero apaisada y siempre del mismo tamaño: el
nombre de la sección en su color, el título de la nota atenuado, el contenido real con la fuente del
editor recortado con fundido, y el pie con palabras/tareas y las marcas "Text" / "Hidden from AI".
Permite ojear sin navegar.

- **Dónde:** celdas de sección del sidebar (salvo la sección abierta), de la vista de contenido y del
  peek de grupo; pestañas del editor (salvo la activa); resultados de los paneles de IA (Related / Chat)
  que apuntan a una sección.
- **Cuándo:** tras un breve retardo, para no parpadear al barrer varias pestañas; entrada sutil (solo
  fundido con reducir movimiento). Se cierra al quitar el ratón o con cualquier clic.
- **Posición:** en sidebar, grupos y editor cuelga **junto al cursor** hacia abajo-derecha, para no tapar
  el contenido a la derecha del ratón; en los paneles de IA, al lado del elemento. Se recoloca si no
  cabe.
- Secciones **vacías**: "Empty section · click to write". Las de notas **cifradas y bloqueadas** no se
  previsualizan (no hay contenido en memoria).
- Las **imágenes pegadas** se ven como miniatura, nunca su base64; en Modo texto, como `![alt]([image])`.
- En la **vista cerebro** la interacción es por clic, no por hover:
  [brain-ai.md](brain-ai.md#la-vista-cerebro-fase-2-de-el-cerebro).
