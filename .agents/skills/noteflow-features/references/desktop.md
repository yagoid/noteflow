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

- **Encrypt note** en el menú `⋯` del editor abre un modal con contraseña.
- En el clic derecho de una nota ya cifrada: **Unlock note** (desbloqueo solo durante la sesión),
  **Lock note** y **Remove encryption** (quita el cifrado permanentemente).
- Las notas bloqueadas no muestran contenido hasta desbloquearlas. AES-256-GCM + PBKDF2 con SHA-256,
  sin clave maestra ni puerta trasera: olvidar la contraseña es perder la nota.
- El CLI no lee ni edita el contenido de las notas cifradas. Formato en disco:
  `.agents/context/note-format.md`.

## Ventana sticky (nota flotante)

Botón `⧉` de la toolbar del editor, `Ctrl+S` (sección actual) o `Ctrl+G` (todas las secciones).
Implementación: `.agents/context/desktop/windows.md`.

- Siempre encima, redimensionable; se pueden abrir varias. Modo markdown o modo texto como el editor
  principal, con los cambios sincronizados en tiempo real con la ventana principal.
- **Recuerda dónde se dejó** (por PC, también tras reiniciar): reabre en su último sitio y tamaño. Si
  ese sitio quedó en un monitor desconectado, o esa sticky ya está abierta, se abre en la posición por
  defecto.
- **Discreta:** sin bordes ni sombra, con el fondo del editor también en la barra de título (que sirve
  para arrastrarla). Los botones de la barra (fijar, plegar, minimizar, cerrar) solo se ven con el
  ratón encima o con foco, y en reposo la ventana queda algo translúcida.
- **Plegar:** se contrae con animación a una **píldora** en la esquina superior derecha de la pantalla
  (las píldoras se apilan): solo el título de la nota con un triángulo del color de la sección. Con el
  ratón encima o con foco crece hacia el centro para enseñar minimizar y cerrar. Clic (o
  Enter/Espacio) la despliega; arrastrarla la mueve. Si se mueve, esa sticky recuerda el sitio de su
  píldora y se pliega ahí en adelante; para volver a la pila, se arrastra a la esquina.
- **Recuerda si estaba plegada** (por PC): una sticky que se abre al arrancar el ordenador y se dejó
  plegada vuelve ya plegada, sin animación. Abrirla a mano desde la app la abre siempre desplegada.
- **Cambiar de sección** sin abrir otra ventana: con 2+ secciones, el nombre de la sección en la barra
  de título abre un desplegable con todas (navegable con teclado; al elegir, el foco pasa al
  contenido). Recuerda la sección si se recarga la ventana (Ctrl+R), no al reiniciar la app: las que
  se abren al arrancar vuelven con su sección configurada. Con una sola sección llamada `New`/`Main`
  no se muestra el nombre. Funciona en notas cifradas desbloqueadas (siguen en solo lectura).

## System tray

La app vive en la bandeja del sistema: cerrar con `×` la oculta, no la termina.

- **Clic en el icono:** muestra u oculta la ventana.
- **Clic derecho:** Open NoteFlow, New Note, Open notes folder y Quit.
- **Atajo global** `Ctrl+Shift+Space`: muestra u oculta NoteFlow aunque la ventana esté oculta.

## Plantillas de nota (Note Templates)

Notas reutilizables con título y secciones predefinidas, en `templates.json` del dir de notas, así que
**se sincronizan** como el resto de metadatos.

- **Crear:** `⋯` del editor → **Save as template**; captura título y secciones de la nota y pide un
  nombre (por defecto, el título). Oculto si la nota está cifrada y bloqueada.
- **Usar:** clic derecho en el `+` del sidebar → **From template** (submenú con las plantillas), o
  Ajustes → **Templates**, que las lista con **New note** (crea la nota con ids de
  sección nuevos, la abre y cierra Ajustes), renombrar (✎ o doble clic; también `F2`) y borrar (con
  confirmación). Una plantilla sin secciones crea una nota con una sección vacía con el nombre por
  defecto en el idioma de la app.
- Estado vacío: invita a usar `⋯` → Save as template.

## Startup settings

Ajustes → Startup:

- **Launch on system startup:** NoteFlow arranca al iniciar sesión, oculto en la bandeja.
- **Open as sticky at startup:** qué secciones se abren como sticky al arrancar (solo con el
  autoarranque activo; las notas cifradas no aparecen).

## Tour "What's new" / tutorial

Las diapositivas y su orden están en `src/components/WhatsNew/whatsNewSlides.ts`. Implementación:
`.agents/context/desktop/settings-tour.md`; cómo se graban los clips:
`.agents/context/release/capture.md`.

### Cuándo sale

- Solo en la **ventana principal** (nunca en sticky ni ventanas de sección), poco después de cargar
  las notas, si hay diapositivas que **este dispositivo** no ha visto. El registro de vistas es local,
  no se sincroniza.
- Instalación limpia: todas (menos las de versión) con la cabecera «Discover NoteFlow». Tras
  actualizar: solo las nuevas, con «New in NoteFlow vX.Y.Z».
- Si hay otro modal abierto espera a que se cierre; si la app arrancó oculta en la bandeja, sale al
  mostrar la ventana.
- Cada diapositiva cuenta como vista al mostrarse; cerrar o saltar el tour de arranque marca vistas
  todas las de ese lote.

### Qué es

- Un popup grande sobre fondo difuminado. Cada diapositiva es un clip corto en bucle de la propia app
  dentro de un marco de ventana (o, sin clip, un icono animado en el color de la diapositiva), un
  título, un texto breve y chips de atajos (`Ctrl`/`⌘` según la plataforma). Los clips pueden ir
  grabados por idioma de la UI.
- La diapositiva de **tareas con agentes** lleva un interruptor que es **el mismo ajuste sincronizado**
  que Ajustes → Agent tasks: la activa o la apaga y muestra su estado real. La de la **app móvil**
  lleva el enlace a su ficha de Google Play.
- La última, «And much more», es una rejilla de chips que se despliegan (uno abierto a la vez) con una
  o dos frases de qué hace cada función y dónde está.
- **Diapositivas de versión** («Also new in vX.Y»): las novedades pequeñas de una versión, sin vídeo,
  como la rejilla de «And much more». Solo salen a quien **actualiza** (cierran el lote de su versión);
  en una instalación nueva se dan por vistas y no forman parte de *Play full tour*.

### Navegación

Atrás / Siguiente, puntos de progreso clicables, contador, `←`/`→`, `Enter`, `Esc` y un **Skip**
discreto; la última termina con **Start writing**. Con `prefers-reduced-motion` solo hay fundidos y
los clips no se reproducen. Mientras está abierto, el resto de la app no recibe teclas (ni `Ctrl+N` ni
`Delete`) y el foco se queda dentro del tour.

### Volver a verlo

**Ajustes → Tutorial:** **Play full tour** y una tarjeta por diapositiva (miniatura que se reproduce
al pasar el ratón, badge **New** si no se vio, versión en que se añadió); un clic abre el tour en esa
diapositiva. Las de versión van aparte, en **Release notes** (la más nueva primero), y su tarjeta abre
solo esa. También desde la paleta: **What's new / Tutorial**. El tour se abre encima de Ajustes.

## Nota de bienvenida (primera ejecución)

Para que la app no se abra vacía, la **primera vez** que se ejecuta en un equipo (sin notas en el dir y
sin sync configurado) crea y abre la nota «Welcome to NoteFlow» / «Bienvenida a NoteFlow», en el
idioma de la UI de ese momento (después es contenido normal). Seis secciones en modo markdown con lo
básico: atajo global, notas, secciones, escritura, notas flotantes y sync + IA, con las teclas de la
plataforma.

- **Nunca se sincroniza** (ni Cloud ni GitHub, tampoco desde el CLI), aunque se edite: si el usuario
  instala la app en otro ordenador que ya sincroniza, la nota no llega al remoto y borrarla no borra
  nada allí. La propia nota lo dice. No hay botón para convertirla en nota normal; *Duplicate* sí crea
  una nota normal que se sincroniza.
- **No vuelve:** se borra como cualquier nota y no se recrea. Solo sale en una instalación nueva (sin
  ajustes de antes): a quien actualiza no le aparece nunca.

Detalle técnico: `.agents/context/architecture.md` (`welcomeNoteSeeded`) y
`.agents/context/sync/edge-cases.md` § "Notas solo-locales".

## Auto-actualización (in-app)

- Con una versión nueva en GitHub aparece el icono ⬇ en el TitleBar (y un aviso en Ajustes). Al
  pulsarlo descarga (el botón muestra el %, luego «Installing…») y se actualiza **sin popups del SO ni
  cerrar y reabrir a mano**:
  - **Windows:** la barra de progreso nativa del instalador, se cierra sola y se reabre actualizada,
    sin el aviso de «cierra la aplicación» ni UAC.
  - **Linux con AppImage:** se reemplaza en su sitio y se relanza.
  - **Linux Debian** (`.deb`): instala el `.deb` nuevo pidiendo la contraseña de root (diálogo del
    sistema, inevitable en una instalación de sistema) y se relanza.
  - **Arch y otras distros** (sin paquete publicado): abre la página de releases en el navegador, sin
    aviso de error.
- Las descargas solo vienen de hosts oficiales de GitHub (allowlist de seguridad).
- **Versión Microsoft Store** («NoteFlow - Quick Notes»): sin auto-actualización (la actualiza la
  Store; Ajustes → About lo indica), sin *Launch on system startup* y sin CLI (ni *Connect the CLI
  too* ni la skill para agentes); cada panel lo explica y remite a la versión de GitHub. Detalle:
  `.agents/context/release.md` § "Microsoft Store".

Detalle técnico: `.agents/context/desktop/platform.md` § "Auto-update in-app".

## CLI companion (`noteflow` en terminal)

Script Node.js autónomo (`cli/noteflow.js`) que opera directamente sobre los `.md`, sin la app
abierta: útil en equipos sin pantalla y para agentes de IA. Comandos y uso: skill `noteflow-cli`
(`cli/noteflow-cli/SKILL.md`).

## Atajos de teclado completos

La lista que ve el usuario está en `src/components/Settings/ShortcutsPanel.tsx` (Ajustes → Atajos). Lo
que no sale allí:

- **macOS:** atrás/adelante es `⌘[` / `⌘]` y mover columna de tabla `⌘⌥←/→`, porque `⌥←/→` salta
  palabras. `Mod` = `Ctrl`, o `⌘` en macOS.
- **Atrás/adelante** también con los botones laterales del ratón.
- `Ctrl+'` fija o suelta el sidebar; en la vista cerebro muestra u oculta sus notas, y en la de
  agentes funciona como en el editor con su propio modo.
- `Ctrl+Click` sobre un tag de sección abre esa sección en un panel nuevo.
- `Ctrl+M` alterna modo texto / modo markdown; con el foco en el editor también `Ctrl+Shift+E`.
- **`F2`** renombra lo seleccionado: la sección activa en el editor (también con el cursor en el
  cuerpo) o, con el foco en ella, una pestaña del mapa de secciones, un tag de sección, una nota del
  sidebar, una cabecera de grupo o carpeta, una tarjeta de la vista de nota o una plantilla. En nota,
  sección, grupo y carpeta el campo se abre con el nombre seleccionado.
- `Ctrl+A` selecciona secciones en la vista de nota y notas visibles en la vista de contenido.
- **Vista de contenido:** `↑ ↓` cambia de nota, `← →` de sección, `Intro` abre en el editor. **Vista
  de nota:** flechas mueven el foco entre tarjetas, `Intro` abre la sección, `F2` la renombra.
- **Línea vacía junto a un bloque:** `↑`/`←` al principio del bloque que abre la sección (tabla,
  código, kanban, dibujo, `---`, lista, cita…) crea una línea vacía encima con el cursor, y `↓`/`→` al
  final del que la cierra, debajo; junto a texto o encabezado solo `↑`/`↓`. También un clic en el hueco
  sobre el primer bloque o bajo el último.
- Con un dibujo o un divider (`---`) seleccionado, `Enter` / `Shift+Enter` crea una línea debajo, y
  escribir o pegar también va debajo, nunca lo sustituye.
- Atajos de tabla con sus límites: `.agents/skills/noteflow-features/references/tables-drawing.md`
  § "Teclado en una tabla".
- Dentro del lienzo de dibujo mandan los atajos de Excalidraw; los de NoteFlow no actúan mientras está
  abierto.

## Persistencia y almacenamiento

- Notas en `~/noteflow-notes/` (Windows/macOS) o `~/.local/share/noteflow-notes/` (Linux); la carpeta
  se cambia en Ajustes → Data → *Choose notes directory*.
- Formato v2, carpeta por nota: `note.md` con el frontmatter y un `.md` por sección
  (`.agents/context/note-format.md`). Guardado automático con debounce.
- Junto a las notas, los metadatos sincronizables (grupos, carpetas, colores de sección, orden,
  plantillas, fragmentos y `ui-settings.json`).
- **Qué viaja y qué no:** la apariencia (tema, fuente, acento, colores del editor) y los ajustes del
  editor (tamaño y familia de fuente, ancho legible, índice flotante) se sincronizan en
  `ui-settings.json`; la escala de UI, el idioma, el autoarranque, el estado de la UI y el token de
  sync son de cada dispositivo (`settings.json` del userData). Detalle:
  `.agents/context/architecture.md`.
