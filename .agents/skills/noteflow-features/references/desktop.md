# Escritorio: sticky, bandeja, plantillas, arranque, tour, actualizaciones y atajos

- [Encriptación de notas](#encriptación-de-notas)
- [Ventana sticky (nota flotante)](#ventana-sticky-nota-flotante)
- [System tray](#system-tray)
- [Plantillas de nota (Note Templates)](#plantillas-de-nota-note-templates)
- [Startup settings](#startup-settings)
- [Tour "What's new" / tutorial](#tour-whats-new--tutorial)
- [Nota de bienvenida (primera ejecución)](#nota-de-bienvenida-primera-ejecución)
- [Auto-actualización (in-app)](#auto-actualización-in-app)
- [CLI companion (`noteflow` en terminal)](#cli-companion-noteflow-en-terminal)
- [Atajos de teclado completos](#atajos-de-teclado-completos)
- [Persistencia y almacenamiento](#persistencia-y-almacenamiento)

## Encriptación de notas

- **Encrypt note** → menú `⋯` del editor → modal con contraseña.

Desde el menú contextual (right-click en nota), solo si la nota ya está cifrada:
- **Unlock note** → pide contraseña para acceder (desbloqueo solo durante la sesión).
- **Lock note** → vuelve a bloquear una nota desbloqueada.
- **Remove encryption** → elimina el cifrado permanentemente.

Las notas bloqueadas no muestran contenido hasta desbloquear.
Algoritmo: **AES-256-GCM + PBKDF2** (310.000 iteraciones, SHA-256). Sin master key ni backdoor.
El CLI ignora las notas cifradas.

---

## Ventana sticky (nota flotante)

Botón `⧉` en la toolbar del editor (o `Ctrl+S` para la sección actual, `Ctrl+G` para todas):
- Siempre encima (`alwaysOnTop`). Tamaño 300×300px la primera vez, redimensionable (mín. 200×200).
- **Recuerda dónde la dejaste** (por PC, también tras reiniciar el ordenador): al volver a abrir esa
  sticky (a mano o al arrancar) aparece en su último sitio y con su último tamaño. Si ese sitio quedó
  en un monitor que ya no está conectado, o esa misma sticky ya está abierta, se abre en la posición
  por defecto (en cascada arriba, centrada).
- Discreta: sin bordes, sombra ni línea de color, con el fondo del editor también en la barra de título
  (que sirve para arrastrarla) y esquinas redondeadas. Los botones de la barra (fijar, plegar, minimizar,
  cerrar) solo se ven con el ratón sobre la nota o cuando tiene el foco, y en reposo (sin foco ni ratón) la
  ventana queda al **90 %** de opacidad.
- Modo markdown o modo texto, igual que el editor principal.
- Cambios sincronizados con la ventana principal en tiempo real.
- Se pueden abrir varias a la vez.
- **Plegar/desplegar** (fold/unfold): desde su barra de título se contrae, con animación, a una **píldora**
  en la esquina superior derecha de la pantalla (las píldoras se apilan, alineadas por la derecha). La
  píldora es solo el título de la nota (máx. 220 px, recortado con «…»; el tooltip lo da entero) con un
  **triángulo del color de la sección** en la esquina, al **85 %** de opacidad. Con el ratón encima (o foco
  de teclado) pasa al 100 % y crece hacia el centro de la pantalla para enseñar **minimizar** y **cerrar**.
  **Clic** en cualquier otro punto (o Enter/Espacio) la despliega; **arrastrarla** la mueve (su ancho lo
  manda el título, no se redimensiona). Si la mueves, esa sticky recuerda el sitio de su píldora (por PC,
  también tras reiniciar) y las próximas veces se pliega ahí en vez de en la esquina; las que nunca se
  movieron siguen apilándose. Para volver a la esquina, arrástrala hasta allí.
- **Recuerda si estaba plegada** (por PC): una sticky configurada para abrirse al arrancar el
  ordenador (Ajustes → Startup) que dejaste plegada vuelve a abrirse **ya plegada** (como píldora, en
  su sitio recordado o en la pila de la esquina, sin animación); al desplegarla recupera su tamaño y
  sitio normales. Si la dejaste desplegada, se abre desplegada. Abrirla a mano desde la app la abre
  siempre desplegada.
- **Cambiar de sección** sin abrir otra ventana: si la nota tiene 2+ secciones, el nombre de la sección
  en la barra de título (con `⌄`, tooltip *Switch section*) abre un desplegable con todas las secciones
  (punto de color + nombre, ✓ en la actual). Teclado: Enter/Espacio/↓ abre, ↑/↓ (cíclico), Home/End,
  Enter/Espacio elige (el foco pasa al contenido de la nueva sección), Escape/Tab cierra. La sticky
  recuerda la sección elegida si se recarga esa ventana (Ctrl+R); no al reiniciar la app: las stickies
  configuradas para abrirse al arrancar vuelven con su sección configurada. Con una
  sola sección llamada `New`/`Main` no se muestra el nombre. En notas cifradas desbloqueadas también
  funciona (todas siguen en solo lectura).

---

## System tray

La app vive en el system tray. Al cerrar con `×` se oculta (no termina).

**Click en icono** → muestra/oculta la ventana.
**Right-click** → menú:
```
  Open NoteFlow
  New Note
  ─────────────
  Open notes folder
  ─────────────
  Quit
```

**Atajo global del sistema** (funciona aunque la ventana esté oculta):
- `Ctrl+Shift+Space` → muestra/oculta NoteFlow.

---

## Plantillas de nota (Note Templates)

Notas reutilizables con título + secciones predefinidas. Se guardan en `templates.json` (en el dir
de notas, **se sincroniza** con GitHub como el resto de metadatos).

- **Crear una plantilla:** menú `⋯` del editor → **Save as template**. Captura el título y las
  secciones de la nota actual; un pequeño modal pide el nombre (default = título de la nota o
  `Untitled template`). Oculto si la nota está **cifrada y bloqueada** (sin sesión desbloqueada).
- **Usar una plantilla:** Settings → **Templates** lista las plantillas guardadas. Cada una tiene
  **New note** (crea una nota a partir de la plantilla — regenera ids de sección frescos, navega a la
  nota y cierra Ajustes), **rename** (botón ✎ o doble-click sobre el nombre) y **delete** (con
  confirmación). Si la plantilla no tiene secciones, la nota nace con una sección vacía con el nombre por defecto en el idioma de la app («Note» / «Nota»).
- Estado vacío: mensaje invitando a usar el menú `⋯` → Save as template.

---

## Startup settings

Settings → Startup:
- **Launch on system startup**: NoteFlow arranca al iniciar sesión (oculto en el tray).
- **Open as sticky at startup**: selecciona qué secciones se abren como sticky al arrancar (solo
  si el autostart está activo; las notas cifradas no aparecen).

---

## Tour "What's new" / tutorial

- **Cuándo sale:** al arrancar la **ventana principal** (nunca en stickies ni ventanas de sección),
  ~0,7 s después de cargar las notas, si hay diapositivas que **este dispositivo** no ha visto. En
  una instalación limpia (o el primer arranque con el tour) salen **todas** (menos las de versión) con la cabecera
  **"Discover NoteFlow"**; tras una actualización, **solo las nuevas** con **"New in NoteFlow
  vX.Y.Z"**. Si hay otro modal abierto espera a que se cierre; si la app arrancó oculta en el tray,
  sale cuando se muestra la ventana. El registro de vistas es local (no se sincroniza).
- **Qué es:** popup grande (~880×580, se adapta a ventanas pequeñas) con fondo difuminado. Cada
  diapositiva = un clip corto en bucle de la propia app dentro de un marco de ventana (o, si no hay
  clip, un icono animado con anillos y partículas en el color de la diapositiva) + título + texto
  breve + chips de atajos (`Ctrl`/`⌘` según la plataforma). Diapositivas actuales, en orden: secciones
  en pestañas (el `+` de la barra de pestañas), el Cerebro (con su panel de IA: elegir proveedor y
  preguntar), enlazar secciones + paleta, captura rápida (botón de nota temporal del sidebar,
  `Ctrl+Shift+Space`), sticky / ventanas separadas, kanban, la IA, tus agentes de IA con el CLI (el clip
  abre en un terminal: el agente ejecuta `noteflow add` y la tarea aparece en vivo en la app), sync
  (GitHub / NoteFlow Cloud), el mapa de
  secciones plegado del sidebar (y cambiarlo a fila desde el menú ⋯ del pie), los fragmentos del
  botón del sello, las tareas con agentes (v2.3.0: encargar tareas de la checklist a tu agente de
  código con el icono del robot y **Run**; el clip, con rótulos numerados de los tres pasos, abre un
  terminal genérico donde el agente trabaja con `noteflow task …` mientras la nota muestra la tarea en
  curso, el tick al acabar y su informe; bajo el texto pregunta «Do you use coding agents like Claude
  Code or Codex?» con un interruptor grande que la activa ahí mismo —el mismo ajuste (sincronizado) que Ajustes →
  Agent tasks, así que también la apaga y muestra su estado real—), los archivos vinculados (v2.3.0: editar un `.md` o cualquier archivo de texto externo en su sitio, vincularlo desde el `+` o abrirlo desde el sistema), los dibujos (v2.3.0: `/draw` y Mermaid),
  **"Also new in v2.3"** (diapositiva de versión, ver abajo), la app móvil (v2.4.0, "NoteFlow in your
  pocket": la app de Android ya está en Google Play y se sincroniza por GitHub o NoteFlow Cloud; iPhone
  más adelante; bajo el texto, el enlace **Get it on Google Play** abre su ficha en el navegador) y
  "And much more"
  (rejilla: notas cifradas, plantillas, temas y acentos, tareas con alarma, vista dividida
  `Ctrl+Click`, CLI, importar de Notion y Keep; cada chip se pulsa y despliega 1–2 frases de qué
  hace y dónde se encuentra, uno abierto a la vez). Los clips pueden estar grabados por idioma de la UI.
- **Diapositivas de versión** ("Also new in vX.Y"): las novedades más pequeñas de una versión, sin
  vídeo, como la rejilla de chips desplegables de "And much more". La de la v2.3: tablas tipo hoja de
  cálculo, historial de versiones de una sección (Cloud), autocompletado con
  IA (beta, NoteFlow AI), atrás/adelante (`Alt+←/→`, `⌘[`/`⌘]`), sacar una nota a su ventana
  arrastrándola, arrastrar tareas para ordenarlas, las tareas hechas bajan al final (Ajustes → Editor
  → Move checked items to the bottom) y el progreso de las checklists. Solo salen a quien
  **actualiza** (cierran el lote de su versión); en una instalación nueva no se muestran (se dan por
  vistas) y tampoco forman parte de "Play full tour".
- **Navegación:** Atrás / Siguiente, puntos de progreso clicables (el activo se estira), contador
  "3 / 13", `←`/`→`, `Enter` (siguiente), `Esc` (cerrar) y **Skip** discreto. La última diapositiva
  termina con **"Start writing"**. Transiciones direccionales con reveal escalonado; con
  `prefers-reduced-motion` todo se queda en fundidos y los clips no se reproducen (se ve su imagen
  fija o el icono sin animar). Mientras está abierto, el resto de la app no recibe teclas (ni
  atajos como `Ctrl+N` ni `Delete`) y el foco se queda dentro del tour.
- **Visto:** cada diapositiva cuenta como vista al mostrarse; cerrar o saltar el tour de arranque
  marca vistas todas las de ese lote (no vuelve a salir).
- **Volver a verlo:** **Ajustes → Tutorial** — botón **Play full tour** y una tarjeta por diapositiva
  (miniatura con el clip, que se reproduce al pasar el ratón salvo con reduced motion; badge
  **New** si aún no se vio;
  versión en que se añadió). Click en una tarjeta → abre el tour en esa diapositiva (navegable a
  todas). Las diapositivas de versión van aparte, debajo, en **Release notes** (la más nueva
  primero): su tarjeta abre solo esa diapositiva, con la cabecera "New in NoteFlow vX.Y.Z". También
  desde la paleta de comandos: **What's new / Tutorial**. El tour se abre encima de
  Ajustes, que sigue abierto debajo.

---

## Nota de bienvenida (primera ejecución)

Para que la app no se abra vacía, la **primera vez** que se ejecuta en un equipo (sin ninguna nota en el
dir de notas y sin sync configurado) crea una nota **"Welcome to NoteFlow"** / **"Bienvenida a
NoteFlow"** (según el idioma de la UI en ese momento; después es contenido normal y no cambia con el
idioma) y la abre, porque es la única. Seis secciones en modo markdown que enseñan lo básico: bienvenida
y atajo global, notas (crear, temporal, paleta, búsqueda, grupos/carpetas, favoritos, abrir en paralelo),
secciones (`Ctrl+T/W/Tab`, renombrar, reordenar, menú), escritura (markdown, `/`, bloque de código,
checklist con tareas que se pueden marcar, `Ctrl+M`), notas flotantes (`Ctrl+S/G`) y sync + IA. Las
teclas salen como en la plataforma (`⌘`/`⌃` en macOS).
- **Nunca se sincroniza** (ni NoteFlow Cloud ni GitHub, tampoco desde el CLI), aunque se edite: si el
  usuario instala la app en otro ordenador que ya sincroniza con su cuenta o su repo, la nota no llega a
  los demás dispositivos ni al remoto, y borrarla no borra nada allí. La propia nota lo dice. No hay
  botón para convertirla en nota normal (para conservar algo, se copia a otra nota); *Duplicate* sí crea
  una nota normal que se sincroniza.
- **No vuelve:** se puede borrar como cualquier nota y no se recrea. Solo sale en una instalación nueva
  (sin ajustes guardados de antes): a quien ya usaba la app y actualiza no le aparece nunca, tenga o no
  notas o sync. Detalle técnico: `architecture.md` (`welcomeNoteSeeded`) y `sync.md` ("Notas
  solo-locales").

---

## Auto-actualización (in-app)

- Al detectar una versión nueva en GitHub, aparece el icono ⬇ en el TitleBar (y un aviso en
  Settings).
- Al pulsarlo, NoteFlow descarga el instalador (el botón muestra el % y, al terminar, un spinner
  "Installing…") y se actualiza **sin popups del SO ni cerrar/reabrir a mano**:
  - Windows: muestra la **barra de progreso nativa del instalador**, se cierra sola y se reabre ya
    actualizada — **sin el popup "cierra la aplicación" ni UAC** (instalador NSIS lanzado con
    `--updated`, que omite ese prompt).
  - Linux, ejecutándose desde su **AppImage**: se reemplaza a sí misma en su ubicación y se relanza.
  - Linux **Debian-based** (instalada con el `.deb`): instala el `.deb` nuevo — pide la contraseña de
    root (diálogo del sistema, inevitable al instalar a nivel de sistema) y se relanza.
  - Linux **Arch y otras distros** (sin paquete publicado para ellas): el botón **abre la página de
    releases en el navegador** para descargar el AppImage a mano (sin aviso de error).
- En Windows, la instalación queda cubierta por la barra de progreso nativa de NSIS. En Linux el
  feedback durante la instalación es el propio diálogo de root (deb) o es casi instantáneo
  (AppImage). Dentro de la app, el botón del TitleBar muestra `%` de descarga → spinner
  "Installing…" hasta que la ventana se cierra.
- Descargas restringidas a hosts oficiales de GitHub (allowlist de seguridad).
- **Versión Microsoft Store** ("NoteFlow - Quick Notes"): sin auto-actualización (la actualiza la
  Store; Settings → About solo lo indica), sin "Launch on system startup", sin CLI (ni "Connect the
  CLI too" ni la skill para agentes): cada panel muestra una explicación y remite a instalar NoteFlow
  desde GitHub. Detalle en `.agents/context/release.md` § Microsoft Store.
- Detalle técnico (elección del asset, allowlist, instalación por plataforma): `.agents/context/patterns.md`
  § "Auto-update in-app".

---

## CLI companion (`noteflow` en terminal)

Script Node.js standalone (`cli/noteflow.js`) que opera directamente sobre los `.md`, sin
necesidad de tener la app abierta. Útil en headless/RPi y para agentes de IA.

Comandos principales: `add`, `new`, `list`, `get`, `delete`, `rename`, `sections`, `favorite` (alias `pin`),
`archive`, `groups`, `group create/delete`, `login`, `logout`, `push`, `pull`/`update`,
`status`, `self-update`. Los comandos de lectura aceptan `--json`.

> Referencia completa: skill `noteflow-cli` (y `cli/noteflow-cli/SKILL.md`).

---

## Atajos de teclado completos

Fuente de verdad: `src/components/Settings/ShortcutsPanel.tsx`.

### App
| Atajo | Acción |
|---|---|
| `Ctrl+Shift+Space` | Mostrar/ocultar app (global del sistema) |
| `Ctrl+N` | Nueva nota |
| `Ctrl+Shift+N` | Nueva nota temporal (24h) |
| `Ctrl+P` | Command palette |
| `Ctrl+Shift+F` | Buscar en todas las notas (sidebar) |
| `Ctrl+'` | Fijar / desfijar sidebar (fijado ⇄ flotante; en la vista cerebro, mostrar/ocultar sus notas; en la de agentes, como en el editor con su propio modo) |
| `Ctrl+Click` | Abrir nota en paralelo (sobre un tag de sección: esa sección en un panel nuevo) |
| `Alt+←/→` (macOS `⌘[` / `⌘]`) · botones laterales del ratón | Atrás / adelante entre notas y vistas |

### Secciones
| Atajo | Acción |
|---|---|
| `Ctrl+T` | Nueva sección |
| `Ctrl+W` | Eliminar sección |
| `Ctrl+Tab` | Siguiente sección |
| `Ctrl+Shift+Tab` | Sección anterior |
| `F2` | Renombrar lo seleccionado: en el editor (también con el cursor en el cuerpo), la sección activa; con el foco en una pestaña del mapa de secciones, un tag de sección o una fila de nota del sidebar, una cabecera de grupo/carpeta (sidebar o raíl de la vista de contenido), una tarjeta de la vista de nota o una plantilla (Ajustes → Plantillas), ese elemento (en nota, sección, grupo y carpeta el campo abre con el nombre seleccionado) |
| `Ctrl+A` | Seleccionar todo (secciones en la vista de nota, notas visibles en la vista de contenido) |
| `↑ ↓` / `← →` / `Intro` | Vista de contenido: cambiar de nota / de sección / abrir en el editor |
| `← → ↑ ↓` / `Intro` / `F2` | Vista de nota: mover el foco entre tarjetas / abrir la sección / renombrarla |
| `Delete` | Borrar nota seleccionada (cuando no se edita) |

### Sticky notes
| Atajo | Acción |
|---|---|
| `Ctrl+S` | Abrir sección actual como sticky |
| `Ctrl+G` | Abrir todas las secciones como sticky |

### Editor
| Atajo | Acción |
|---|---|
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+U` | Negrita / Cursiva / Subrayado |
| `Ctrl+E` | Código inline |
| `Ctrl+Shift+B` | Bloque de código |
| `Ctrl+F` | Buscar dentro de la nota |
| `Ctrl+M` | Alternar modo texto / modo markdown (también `Ctrl+Shift+E` con el foco en el editor) |
| `Alt+↑` / `Alt+↓` | Mover el ítem de lista (con sus subítems) |
| `↑` / `←` al principio del bloque que abre la sección —tabla, bloque de código, kanban, dibujo, `---`, lista, checklist, cita, texto o encabezado— (`↓` / `→` al final del que la cierra; junto a texto o encabezado solo `↑` / `↓`) | Crea una línea vacía encima (debajo) con el cursor, salvo que ya haya una; también un clic en el hueco sobre el primer bloque o bajo el último |
| `Tab` / `Esc` (con sugerencia de IA visible) | Aceptar / descartar el autocompletado con IA |
| `Ctrl++` / `Ctrl+-` / `Ctrl+0` | Fuente: aumentar / disminuir / reset |

### Tablas
Con el cursor o una selección de celdas en una tabla (`Mod` = `Ctrl`, `⌘` en macOS).

| Atajo | Acción |
|---|---|
| `Alt+↑` / `Alt+↓` | Mover la fila arriba / abajo |
| `Alt+←` / `Alt+→` (macOS `⌘⌥←/→`) | Mover la columna a la izquierda / derecha |
| `Mod+Enter` | Insertar una fila debajo |
| `Mod+Shift+Enter` | Insertar una columna a la derecha |
| `Mod+D` | Duplicar la fila |
| `Mod+Shift+Backspace` | Eliminar la(s) fila(s) seleccionada(s) |
| `Alt+Shift+Backspace` | Eliminar la(s) columna(s) seleccionada(s) |
| `Backspace` / `Delete` | Vaciar las celdas seleccionadas |
| `Tab` / `Shift+Tab` | Celda siguiente / anterior (`Tab` en la última celda añade una fila) |

### Dibujos
| Atajo | Acción |
|---|---|
| `Ctrl+Enter` | Editar el dibujo seleccionado (abre el lienzo; también doble clic o «Edit») |
| `Enter` / `Shift+Enter` | Con el dibujo seleccionado: línea nueva debajo (cursor en un párrafo vacío bajo el dibujo) |
| `Enter` / `Shift+Enter` | Con un divider (`---`) seleccionado: línea nueva debajo. Escribir o pegar también va debajo, nunca lo sustituye |
| `Ctrl+Shift+Enter` | En el lienzo: guardar el dibujo y cerrar |

Dentro del lienzo mandan los atajos de Excalidraw (su diálogo de ayuda los lista); los de NoteFlow
no actúan mientras está abierto.

---

## Persistencia y almacenamiento

- Notas en `~/noteflow-notes/` (Windows/macOS) / `~/.local/share/noteflow-notes/` (Linux).
- Junto a ellas: `groups.json`, `folders.json`, `section-colors.json`, `note-order.json`,
  `templates.json`, `snippets.json`, `ui-settings.json` (todo sincronizable).
- Auto-save con debounce tras cada cambio.
- Formato v2 (carpeta por nota): `note.md` con el frontmatter YAML + un `.md` por sección.
- Carpeta configurable desde Settings → Data → "Choose notes directory".
- Ajustes locales (idioma, autostart, estado de UI, token de sync) en `settings.json` del userData.
  La apariencia (tema, fuente, acento, colores del editor) y los ajustes del editor (tamaño/familia
  de fuente, ancho legible, índice flotante) se sincronizan vía `ui-settings.json`; la escala de UI y el idioma
  siguen siendo por dispositivo.
