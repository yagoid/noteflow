# Ventanas: principal, sticky y de sección

- [Ventana frameless + hide-on-close](#ventana-frameless--hide-on-close)
- [Single instance y activación de la ventana](#single-instance-y-activación-de-la-ventana)
- [Ventanas sticky (fold/unfold + shape)](#ventanas-sticky-foldunfold--shape)
- [Ventanas de sección ("Open in new window")](#ventanas-de-sección-open-in-new-window)
- [Recuperación de fallos del renderer](#recuperación-de-fallos-del-renderer)
- [Memoria del renderer: crecimiento del heap de V8 acotado](#memoria-del-renderer-crecimiento-del-heap-de-v8-acotado)

## Ventana frameless + hide-on-close

`frame: false`: los controles de ventana son componentes React que llaman por IPC. Cerrar la ventana
principal la oculta (`win.hide()`) y la app sigue en la bandeja; el atajo global `Ctrl+Shift+Space` la
muestra u oculta. Consecuencia: todo lo que necesite salir de verdad (el updater) llama a `app.quit()`.

## Single instance y activación de la ventana

`app.requestSingleInstanceLock()`: una segunda instancia trae la existente al frente (`second-instance` →
`revealMainWindow()` → `showWindow()`; en macOS `activate` usa la misma ruta fuera de la salida). Todo en
`electron/main.ts`.

### El proceso que pierde el lock no arranca

`app.quit()` no aborta el arranque: el callback de `app.whenReady()` empieza con `if (!gotTheLock) return`
para que el proceso condenado no haga migración, pull inicial, bandeja ni ventana antes de morir.

### AppUserModelId e icono de la barra de tareas (Windows)

`app.setAppUserModelId('dev.noteflow.notes')` (al principio de `whenReady`) debe coincidir con `build.appId`
de electron-builder: agrupa el botón de la barra de tareas con el acceso directo anclado y atribuye bien las
notificaciones. Con ese AUMID, una ventana sin icono propio hereda el icono cacheado del acceso directo del
menú Inicio (que puede estar en blanco): `getIconPath()` debe apuntar a un fichero que exista también
empaquetado (`dist/icon.ico`; `public/` no va en el ASAR). Detalle en
`.agents/context/release/builder.md` § "Icono en la barra de tareas y accesos directos".

### Rebote de always-on-top en `showWindow()` (Windows)

Antes del `focus()`, solo en Windows: `setAlwaysOnTop(true)` → restaurar el valor previo → `moveTop()`.
Motivo: al pulsar el icono anclado con la app en la bandeja, Windows lanza un segundo proceso que pasa a ser
el de primer plano y nos bloquea `SetForegroundWindow`; sin el rebote la ventana sale detrás y hace falta un
segundo clic.

### Lanzamiento durante la salida: relanzar tras salir

Electron retiene el lock hasta `quit`, cuando ya se cerraron las ventanas y se están volcando ediciones. Un
lanzamiento en ese intervalo (el icono pulsado justo tras «Salir») pierde el lock, avisa al proceso
moribundo y muere: «con el primer clic no abre» (Windows y Linux). Por eso `revealMainWindow(argv)` con
`isQuitting` llama a `relaunchAfterQuit(argv)`:

- Una sola vez por salida, `app.relaunch({ args })` con el argv limpiado por `secondInstanceRelaunchArgs`
  (`electron/relaunchArgs.ts`, testeada): quita `argv[0]`, `--noteflow-startup` (el usuario pulsó el icono
  y quiere ver la ventana) y los switches que inyecta Chromium. El relauncher espera a que muera el proceso,
  así que vale en cualquier punto de la salida.
- Un archivo que se pedía abrir («Abrir con NoteFlow») viaja en esos args con las rutas hechas absolutas
  contra el `workingDirectory` del segundo proceso (`absolutizeFileArgs`). Ver
  `.agents/context/notes/linked.md` § "Abrir desde el sistema".
- AppImage: `app.relaunch` no sirve (su helper vive en el montaje FUSE viejo, que se desmonta al salir); se
  usa `relaunchAppImageAfterExit`, el `/bin/sh` desacoplado del updater, sin args (el archivo a abrir se
  pierde).
- No se relanza si el updater está saliendo para instalar (`quittingForUpdate`: relanza él, y en Windows no
  hay que arrancar el exe viejo bajo el instalador). `activate` (Dock de macOS) durante la salida no relanza.

Decisión: `.agents/decisions/desktop-relaunch-after-quit.md` (no soltar el lock en `before-quit`).

### Mostrar la ventana antes de que exista

Fuera de la salida, si `whenReady` aún no ha creado la ventana (espera la migración, la nota de bienvenida o,
al arrancar con el sistema, hasta 10 s de pull inicial), `revealMainWindow()` recuerda la petición en
`showMainWindowWhenCreated` y la muestra en su `ready-to-show`, también en modo `--noteflow-startup`, que
la crearía oculta. Si estuviera destruida (no debería: `close` solo oculta) la recrea.

## Ventanas sticky (fold/unfold + shape)

BrowserWindows extra `alwaysOnTop` que cargan la app con hash `#sticky?noteId=…&sectionId=…`. Renderer:
`src/components/StickyApp.tsx` (desplegada) y `src/components/Sticky/` (`StickyPill.tsx` plegada,
`stickyHooks.ts`, `measurePill.ts`, `sticky.css`). Main: geometría pura en `electron/stickyPill.ts` y
`electron/stickyBounds.ts` (con tests en `tests/electron/`; medidas CSS espejo en `src/lib/stickyPill.ts`),
cableado en `main.ts`. Plegar y desplegar lo anima main (`animateStickyWindow`: ventana y región a la vez);
`unfold` vuelve a los bounds previos (`prevBoundsMap`, solo en memoria). Una animación nueva sustituye a la
que corra en esa ventana (`stickyAnimations`) en vez de pelearse dos `setInterval`.

### Aspecto

«Susurro con doblez»: sin bordes, sombras ni línea de color. La píldora es solo el título con un triángulo
del color de la sección arriba a la derecha (por eso esa esquina tiene radio 2: con el radio normal el
recorte se come el triángulo). Con puntero o `:focus-visible` crece y enseña minimizar y cerrar; el foco de
ventana no cuenta. Lo que no se ve tampoco recibe clics (`pointer-events: none`). La opacidad la decide el
renderer (`stickyOpacity`) y la funde main con `win.setOpacity`; en Linux no existe y va por CSS
(`useStickyOpacity`).

### Píldora: el rect en reposo es la referencia

`FoldedPill.rest` (main) = lo visible sin puntero, en DIP. La ventana es más grande (`[hueco][reposo][hueco]`
y en Windows un margen oculto) y al expandir no se mueve ni cambia de tamaño, para que el título no salte.

- **Windows:** main anima la región de `setShape` (`revealPill`). Trampa: un puntero que pasa despacio de lo
  visible a lo recortado de su propia ventana no genera `pointerleave`. Mientras la píldora quiere estar
  expandida, main mira el cursor cada 90 ms (`watchPillPointer`) y manda `sticky-pill-left`; decide el
  renderer, que luego ignora un enter en las mismas coordenadas (Blink reevalúa el hover en la última
  posición conocida).
- **macOS/Linux** (transparentes): lo anima el CSS; en Linux main ajusta el shape en los extremos solo para
  que el hueco no se coma clics.
- **Lado** (`pillSide`): anclada a la derecha si el centro está en la mitad derecha de su display. En
  Windows/macOS la ventana reserva hueco a ambos lados (`pillFrame().bothSlots`) para que cambiar de lado no
  la mueva; en Linux solo el de su lado (un WM puede rechazar una ventana que asome de la pantalla).
  `pillStart` (renderer) es espejo de `pillFrame` + `pillOffset` (main); un test los compara.
- **Dos triángulos:** anclada a la izquierda la esquina se mueve al crecer; uno encoge y otro crece para no
  depender de que CSS y región vayan al mismo fotograma.
- **Ancho:** lo mide el renderer (`measurePill`) y lo manda al plegar y en cada cambio de título, fuente o
  tema (`stickyPillSize`); `preload` lo pasa de px CSS a DIP con el zoom de la UI. Main conserva el borde
  anclado y la deja dentro de su display. El renderer no cuenta hover hasta el evento `sticky-pill-layout`
  con `settled`.
- **Movida por el sistema:** `moved` no salta siempre; main relee la posición (`syncPillFromWindow`) antes de
  cambiar el ancho y en cada guardado. En `restore` y en cambios de display (`onDisplaysChanged`: región en
  el acto, resto a los 500 ms porque Windows recoloca después) `refreshSticky` la devuelve a la vista y
  reaplica la región.

### Bordes de redimensionar y `setResizable` (Windows)

Los 5 px interiores de la ventana son zona de redimensionar y se comen hover y clics. En Windows nunca se
llama a `setResizable` en una sticky: `setResizable(true)` conmuta WS_THICKFRAME y devuelve para siempre la
sombra y el contorno que quita `thickFrame: false` (medido en Electron 35.7.5; `setMinimumSize`,
`setBounds`, `alwaysOnTop`, `setOpacity`, `setShape`, minimizar y maximizar no lo hacen). Por eso la ventana
lleva un margen oculto de 6 DIP alrededor (`pillFrame().margin`; pegada arriba queda en `y = -6`) y los
rects guardados y apilados son siempre el visible. macOS/Linux usan `setResizable(false)` al acabar el
plegado (antes bloquea el encogido) y `unfold` lo repone. Maximizar se deshace siempre en Windows
(`setBounds` no actúa sobre una maximizada) y en los demás si está plegada.

### `setStickyBounds`/`getStickyBounds`

Nunca `win.setBounds`/`getBounds` a pelo en una sticky: a escala fraccionaria `getBounds` no devuelve lo
que se puso (DIP → px → DIP) y reutilizarlo hacía crecer la ventana en cada arrastre. `logicalBounds`
recuerda lo puesto y lo que informó el SO justo después; mientras informe lo mismo, vale lo puesto.

### Arrastre propio

`useStickyDrag` → `startStickyDrag`/`endStickyDrag`, en la píldora y en la cabecera, porque las zonas
`-webkit-app-region: drag` no reciben hover ni clics en Windows. El renderer captura el puntero (umbral;
`wasDrag()` anula el clic) y main sigue `getCursorScreenPoint()` con el tamaño fijo del inicio (con
`setPosition`, cruzar a un monitor de otra escala la haría crecer). Con dedo o lápiz el cursor no se mueve:
el renderer manda `screenX/screenY` (sin probar con pantalla táctil real). Se ignora durante una animación;
acaba con pointerup/cancel/lostpointercapture, blur, cierre, recarga o caída del renderer, y solo al soltar
se guarda la geometría. Los botones y `[data-no-drag]` no lo inician. Excepción: en Wayland sin X11
(`needsSystemDrag`) no hay posición de cursor ni se puede mover la ventana; main añade `&drag=system` y la
cabecera vuelve a ser zona de arrastre del sistema (la píldora no se puede arrastrar).

### Geometría recordada por PC

`settings.json` → `stickyBounds`, local (los monitores son de cada máquina). Clave = `noteId/sectionId` con
que se abrió la ventana (`stickyKeys`, el mismo par que `startupStickies`; cambiar de sección en el sitio no
cambia la clave). Cada entrada guarda `expanded` y/o `folded`; LRU de 200 entradas, no se limpia al borrar
notas.

- **Cuándo se guarda:** al soltar un arrastre y en los puntos inmediatos (`rememberStickyBoundsNow`: plegar,
  desplegar, `close`). Tras `moved`/`resized` (solo Windows/macOS) con debounce por ventana de 400 ms
  (`createKeyedDebounce`): en macOS `moved` salta continuamente y sin debounce serían decenas de reescrituras
  de `settings.json`, que guarda PAT, refresh token y DEK (más riesgo de lectura rota por el CLI). Los guards
  se evalúan al disparar el timer. Nunca durante una animación o un arrastre, minimizada (Windows reporta
  `-32000`), antes de colocarla ni con un rect no restaurable.
- **Píldora, solo si el usuario la movió:** `FoldedPill.settled` = dónde la dejó la app; solo si `rest`
  difiere (`rectChanged`, > 2 px) se recuerda. Una que se quedó en la pila no guarda nada y sigue apilándose.
- **Cuándo se aplica:** al plegar (`placePill`), con `folded` va ahí con el ancho de hoy conservando el borde
  del lado en que estaba (`restoredPillRest`); si no, a la pila de la esquina (`stackedPillRest`, alineada a
  la derecha, debajo de la más baja de esa columna). Se calcula antes de añadir la ventana a `foldedPills`.
  La protección contra solapes es solo en un sentido: una píldora por defecto se apila bajo una recordada,
  pero una recordada va a su sitio sin mirar. Al abrir, `expanded` sustituye a la cascada
  `getStickyInitialPosition`.
- **Vuelta al sitio por defecto** si el rect ya no es visible (`isRectVisible` contra `display.bounds`, no
  `workArea`: la sticky es always-on-top y puede ir sobre la barra de tareas; ≥ 50 % en un display y el borde
  superior dentro) o si otra ventana con la misma clave ya está abierta (`stickyKeyInUse`).

### Estado plegado recordado

`isFolded` en la misma entrada (solo se guarda `true`). `rememberStickyFolded` se llama al plegar, al
desplegar y al abrir una desplegada (salvo que otra ventana de la misma clave siga plegada).

- Solo se restaura en el arranque (`restoreFolded` desde las `startupStickies`); abrirla a mano la abre
  siempre desplegada.
- **Abrir ya plegada:** solo el renderer sabe medir el título, así que main no la muestra hasta el primer
  pintado y una medida `ready` (con tope `OPENING_PILL_TIMEOUT_MS`). Entonces calcula el rect desplegado como
  en una apertura normal y lo guarda solo en `prevBoundsMap`; el tamaño de la píldora nunca pisa `expanded`.
- **Renderer:** main añade `&folded=1` al hash y `StickyApp` arranca plegada (`isStickyHashFolded`,
  `lib/stickySectionMenu.ts`). El hash sigue el estado en fold/unfold, para que una recarga de la ventana
  plegada no pinte la UI desplegada dentro de la ventana pequeña.

### Transparencia dependiente de plataforma

En Linux/macOS la ventana es `transparent: true` y la forma la da el CSS. En Windows se crea opaca a
propósito: `transparent: true` dejó de componerse bien tras las actualizaciones de Windows 11 (24H2/25H2) y
la ventana quedaba casi invisible; allí la forma la aporta `setShape()` (el DWM ignora `border-radius` al
perder el foco). También en `createStickyWindow()`: `thickFrame: false` (la sombra del sistema ignora la
región), `hasShadow: false` en macOS (la sombra de una ventana transparente no sigue al contenido) y
`acceptFirstMouse` (macOS: el primer clic ya despliega).

### Región (`applyStickyShape`, solo Windows)

`roundedRegion` = tiras horizontales con radio por esquina; plegada o animando, lo que diga `stickyClips`.
Una ventana opaca no baja de 39 px de alto en Windows (el SO recorta el `setBounds`), así que nada usa el
tamaño de la ventana como el de la píldora y `.sticky-pill` pinta su fondo en toda la ventana. Lo que asoma
un fotograma mientras la ventana crece es su `backgroundColor`: el renderer lo pone al color del tema
(`useStickyBackground`, solo Windows). La región va en píxeles físicos: se reaplica en `resize`, `moved`, al
cambiar de escala en un arrastre y en los cambios de display.

### Cambiar de sección en el sitio

`SectionSwitcher` en `StickyApp.tsx`: con 2+ secciones el nombre de la sección es un botón con menú (en una
cifrada desbloqueada, las `unlockedSections`, en solo lectura). Regla de visibilidad del nombre en
`showStickySectionName` (`lib/stickySectionMenu.ts`, testeada).

- Elegir otra sección hace `flushPendingEdits(noteId)` antes de `setSectionId` (el raw guarda en la sección
  capturada al programar), re-keyea el editor y reescribe el hash con `history.replaceState` para que una
  recarga reabra la sección mostrada. Main no sabe qué sección muestra cada sticky: al reiniciar la app se
  abren con su sección configurada.
- Al re-keyear el buffer raw se resetea también `rawComposingRef`: un textarea desmontado a mitad de una
  composición IME no dispara `compositionend`.
- El backdrop del menú va en `[data-no-drag]`: pulsarlo no arrastra la ventana ni mueve el foco. Tras elegir,
  el foco va al contenido de la nueva sección; elegir la actual cierra como Escape.

## Ventanas de sección ("Open in new window")

BrowserWindows frameless sin `alwaysOnTop` (`createSectionWindow()`; `close` las destruye) que cargan
`#section-window?noteId=…&sectionId=…` → `SectionWindowApp`: barra de título propia (`window:maximize` y
compañía actúan sobre la ventana emisora) + `NoteEditor` `standalone` (oculta lo que necesita el shell
principal) en un único panel. Se abren desde el menú de sección, el menú de nota (en la sección en que se
abriría la nota: `noteOpenSectionId()`, `src/lib/noteDragOut.ts`) y la paleta; a propósito no desde el menú
⋯ del editor, y nunca para notas cifradas (`.agents/context/desktop/navigation.md` § "Notas cifradas entre
ventanas").

### Arrastrar una nota fuera de la ventana

`src/components/openNoteWindowOnDragOut.ts`: en el `dragend` de una fila de nota (sidebar o vista de
contenido, este en captura), si `dropEffect === 'none'` y el punto de suelta cae fuera de la ventana
(`isDragEndOutsideWindow`: deben coincidir el test de viewport y el de pantalla; un dragend todo a 0,0 no
es fiable) abre la ventana de sección cerca del cursor. Solo con una nota y nunca cifradas. Main la coloca
con `screen.getCursorScreenPoint()` (en DIP, sin depender del zoom de la UI) y `placeWindowAtPoint()`
(`electron/windowPlacement.ts`); si ya hay ventana en esa nota+sección solo la enfoca. Límites: Esc fuera de
la ventana también da `'none'` y abre; si otra app acepta el texto no se abre.

### Una por nota+sección

Main guarda `sectionWindows`; el renderer informa de su sección actual (`window:section-window-target`) y la
refleja en el hash, así reabrir la misma sección enfoca la ventana y una recarga vuelve a ella. La ventana
sigue a su panel, no al hash: una pill de relación hacia otra nota navega dentro de la propia ventana.

### Rol de ventana `'section'`

`App` fija `setWindowRole('section')` antes del primer render. En ese rol el store no lee ni persiste
`uiState`, no programa alarmas, no poda notas vacías y, si la nota desaparece, el panel queda en «note not
found» en vez de saltar a otra nota. No monta `TitleBar` ni los listeners de IA; sync, indexado, auto-update
y alarmas viven en main. La ventana de chat despegada (`#ai-chat`,
`.agents/context/ai/editor-chat.md` § "Ventana despegada") reutiliza este rol.

Recibe `notes-updated` y `groups-updated` como cualquier ventana y carga grupos, colores de sección y
plantillas (necesarias: «Save as template» reescribe `templates.json` entero). Tiene su propio handler de
atajos; no hay paleta ni `Ctrl+N`.

## Recuperación de fallos del renderer

`render-process-gone` y `unresponsive` recargan la ventana (común tras suspender/reanudar).
`powerMonitor.on('resume')` reemite `notes-updated` con retrasos escalonados por si el disco o el renderer
tardan en volver.

Un error boundary de React (`src/components/ErrorBoundary.tsx`) envuelve ambas ramas de `App.tsx`. Como las
ventanas son frameless, su fallback incluye barra arrastrable, minimizar y cerrar además de «Reload»: sin
ellos una excepción de render dejaría una ventana en blanco que no se puede mover ni cerrar.

## Memoria del renderer: crecimiento del heap de V8 acotado

`electron/v8Flags.ts`. `main.ts` añade el switch `js-flags` = `--heap-growing-percent=30` en el nivel
superior del módulo (antes de `ready`, tras obtener el lock). Llega a todos los renderers (principal,
stickies, ventanas de sección, chat) y solo a ellos: no al main, ni al GPU, ni al `utilityProcess` del
índice de IA ni al CLI. `rendererJsFlags()` (testeada) conserva los flags de la línea de comandos y no pisa
un `--heap-growing-percent` explícito.

- **Probar otro valor sin recompilar:** `NoteFlow.exe --js-flags=--heap-growing-percent=60` (`=0` vuelve al
  factor dinámico de V8). Trampa al comparar: un `--js-flags` pasado así lo lee también el main, cosa que en
  producción no ocurre.
- **Lo que no devuelve la memoria una vez inflada** (probado, no reintentar): un GC forzado por DevTools/CDP,
  `webFrame.clearCache()` (con `backgroundThrottling: false` Chromium degrada la presión a moderada) y
  ocultar o dejar en reposo la ventana. Por eso la solución es impedir el pico.
- **Alcance de lo medido:** pausas de GC de 3–9 ms navegando y tecleando. El cerebro 3D, un chat largo en
  streaming o notas muy grandes no se midieron; si muestran tirones, el primer sospechoso es este flag.
- **Comprobar:** la línea de comandos del proceso `--type=renderer` contiene el flag. Desglose:
  `contentTracing` con `disabled-by-default-memory-infra` (volcado `detailed`), en el renderer
  `blink_gc/main/heap` → `allocated_objects_size` frente a `committed_size` y `pooled_size`;
  `app.getAppMetrics()` da el working set por proceso.
- **Suelo en reposo (~170 MB):** casi todo coste fijo de Electron (renderer, GPU, main, red); cada ventana
  extra es otro renderer.

Decisión: `.agents/decisions/desktop-v8-heap-growing.md`.
