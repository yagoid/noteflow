# Ventanas: principal, sticky y de sección

- [Ventana frameless + hide-on-close](#ventana-frameless--hide-on-close)
- [Single instance y activación de la ventana](#single-instance-y-activación-de-la-ventana)
- [Ventanas sticky (fold/unfold + shape)](#ventanas-sticky-foldunfold--shape)
- [Ventanas de sección ("Open in new window")](#ventanas-de-sección-open-in-new-window)
- [Recuperación de fallos del renderer](#recuperación-de-fallos-del-renderer)
- [Memoria del renderer: crecimiento del heap de V8 acotado (`electron/v8Flags.ts`)](#memoria-del-renderer-crecimiento-del-heap-de-v8-acotado-electronv8flagsts)

## Ventana frameless + hide-on-close
`frame: false`. Los controles de ventana son componentes React → IPC. La ventana principal se
oculta en lugar de cerrarse (`win.hide()`); la app vive en el system tray. Atajo global
`Ctrl+Shift+Space` la muestra/oculta.

## Single instance y activación de la ventana
`app.requestSingleInstanceLock()` — una segunda instancia trae la existente al frente
(`second-instance` → `revealMainWindow()` → `showWindow()`; en macOS `activate` usa la misma ruta fuera de
la salida).
Detalles no obvios, todos en `electron/main.ts`:

- El proceso que **pierde** el lock llama a `app.quit()`, pero eso no aborta el arranque: el callback
  de `app.whenReady()` empieza con un `if (!gotTheLock) return` para que ese proceso condenado no
  haga migración, pull inicial, tray ni ventana antes de morir.
- `app.setAppUserModelId('dev.noteflow.notes')` (solo Win, al principio de `whenReady`) debe coincidir
  con `build.appId` de electron-builder: agrupa el botón de la barra de tareas con el acceso directo
  anclado y atribuye bien las notificaciones. Con ese AUMID, una ventana **sin icono propio** hereda en la
  barra de tareas el icono que la shell tiene cacheado para el acceso directo del menú Inicio (que puede
  estar en blanco): por eso `getIconPath()` debe apuntar a un fichero que exista también empaquetado
  (`dist/icon.ico`; `public/` no va en el ASAR). Detalle y el refresco de accesos directos del instalador en
  `.agents/context/release/builder.md` § "Icono en la barra de tareas y accesos directos".
- `showWindow()` hace, **solo en Windows**, un rebote de always-on-top (`setAlwaysOnTop(true)` →
  restaurar el valor previo → `moveTop()`) antes del `focus()`. Motivo: al pulsar el icono anclado con
  la app oculta en el tray, Windows lanza un segundo proceso que pasa a ser el de primer plano y
  bloquea `SetForegroundWindow` para nosotros; sin el rebote la ventana aparecía **detrás** y hacía
  falta un segundo click.
- **Lanzamiento durante la salida → relanzar tras salir.** Electron retiene el lock hasta `quit`, cuando
  ya se han cerrado todas las ventanas (renderers descargando, ediciones pendientes volcándose); un
  lanzamiento en ese intervalo —el icono anclado pulsado justo tras "Salir"— pierde el lock, avisa al
  proceso moribundo (`second-instance`) y muere: "con el primer click no abre" tras salir (Windows y
  Linux). `revealMainWindow(argv)` con `isQuitting` llama a `relaunchAfterQuit(argv)`: **una sola vez**
  por salida, `app.relaunch({ args })` con el argv recibido limpiado por `secondInstanceRelaunchArgs`
  (`electron/relaunchArgs.ts`, testeada: quita `argv[0]`, `--noteflow-startup` —el usuario ha pulsado el
  icono y quiere ver la ventana— y los switches que inyecta Chromium, `--allow-file-access-from-files` y
  `--original-process-start-time`). `app.relaunch` lanza su relauncher en el acto y este espera a que
  muera el proceso, así que vale en cualquier punto de la salida; tras `quit` el lock ya está libre y no
  llegan más `second-instance` (el lanzamiento arranca solo). **AppImage:** `app.relaunch` no sirve (su
  helper vive en el montaje FUSE viejo, que se desmonta al salir); se usa `relaunchAppImageAfterExit`, el
  `/bin/sh` desacoplado del updater que espera al pid y hace `exec` sin args. Un archivo que el lanzamiento
  pedía abrir ("Abrir con NoteFlow") viaja en esos args, con las rutas relativas hechas absolutas
  (`absolutizeFileArgs`, contra el `workingDirectory` del segundo proceso); en AppImage se pierde (sin args) —
  ver `.agents/context/notes/linked.md` § "Notas vinculadas" → "Abrir desde el sistema". No se relanza si el updater
  está saliendo para instalar (`quittingForUpdate`): ya relanza él, y en Windows no hay que arrancar el
  exe viejo debajo del instalador. `activate` (Dock de macOS) durante la salida no relanza. Medido con
  una ventana que tarda ~1 s en cerrarse: el click pierde el lock, y la instancia relanzada arranca
  ~1 s después del `quit` del proceso viejo (ya muerto), coge el lock y muestra la ventana aunque el
  click llevara `--noteflow-startup`.
- **No soltar el lock antes (`releaseSingleInstanceLock()` en `before-quit`).** Se probó y se descartó:
  la instancia nueva arrancaba mientras la vieja aún volcaba ediciones (`beforeunload` de `App.tsx`),
  reescribía el estado de sync (`cloud-sync-state.json`, el de GitHub) y `activity-log.json` (`will-quit`)
  y, sobre todo, retenía el lock del LevelDB de localStorage de `userData`: Chromium podía dejar al
  renderer nuevo con localStorage en memoria (tema y ajustes perdidos en esa sesión). Relanzar tras
  salir no tiene ningún solape.
- `revealMainWindow()` fuera de la salida: si `whenReady` aún no ha creado la ventana (espera la
  migración, la nota de bienvenida o, al arrancar con el sistema, hasta 10 s de pull inicial) recuerda la
  petición en `showMainWindowWhenCreated` y la muestra en su `ready-to-show` —también en modo
  `--noteflow-startup`, que la crearía oculta—; si estuviera destruida (no debería: su `close` solo
  oculta hasta salir) la recrea.

## Ventanas sticky (fold/unfold + shape)
Stickies = BrowserWindows extra que cargan la app con hash `#sticky?noteId=...&sectionId=...`,
`alwaysOnTop`. Renderer: `src/components/StickyApp.tsx` (nota desplegada) y `src/components/Sticky/`
(`StickyPill.tsx` = la plegada, `stickyHooks.ts` = hover, foco de ventana, opacidad y arrastre,
`measurePill.ts`, `sticky.css`). Main: geometría pura de la píldora y de la región en
`electron/stickyPill.ts` (tests `tests/electron/stickyPill.test.ts`; medidas CSS en
`src/lib/stickyPill.ts`); cableado en `main.ts`. Plegar/desplegar lo anima main
(`fold-to-corner`/`unfold`, `animateStickyWindow`: ventana y región visible a la vez); `unfold` vuelve a
los bounds pre-fold (`prevBoundsMap`, solo en memoria; en una sticky de arranque abierta ya plegada, los
desplegados calculados al abrirla — ver abajo). Una animación nueva **sustituye** a la que corra en esa
ventana (`stickyAnimations`) en vez de pelearse dos `setInterval` por ella.

**Aspecto («susurro con doblez»):** sin bordes, sombras ni línea de color.
- **Plegada:** solo el título (13px/500) sobre `surface-0`, 31px de alto, ancho = título + 12/16 de
  padding con tope 220 (elipsis; el título completo va en el tooltip) y radios 6 salvo **2 arriba a la
  derecha**: ahí va el triángulo del color de la sección (9px, 12 expandida) y con 6 el recorte se lo come.
  Con el puntero encima o con `:focus-visible` crece `PILL_SLOT` = 46px (tope 266) y enseña minimizar y
  cerrar. Clic en lo demás (o Enter/Espacio) despliega; no hay chevron. El foco de **ventana** no cuenta.
- **Normal:** fondo `--bg-editor` también en la cabecera (30px); título `text-muted`, `text` con foco de
  ventana; los botones solo se ven con puntero, foco de ventana o `:focus-visible` dentro. Igual en las
  pantallas cargando/cifrada/no encontrada (`StickyNote`). Lo que no se ve tampoco recibe clics
  (`pointer-events: none`, aquí y en los botones de la píldora).
- **Opacidad:** 0.85 plegada en reposo, 0.9 normal sin foco ni puntero, 1 si no. El renderer manda el
  objetivo (`stickyOpacity`) y main lo funde (`win.setOpacity`, 180ms); en Linux no existe y va por CSS en
  la raíz (`useStickyOpacity`). Salir con el puntero tiene 120ms de gracia (`useHover`).

**Píldora: el rect en reposo es la referencia.** `FoldedPill.rest` (main) = lo visible sin puntero, en
DIP. La ventana es **más grande**: `[hueco][reposo][hueco]` (y en Windows un margen oculto alrededor), con el contenido maquetado en posiciones fijas;
al expandir **la ventana no se mueve ni cambia de tamaño**, así el título no salta:
- **Windows:** main anima la región de `setShape` (`revealPill`, 180ms; con reduced-motion, directa). Lo
  recortado ni se pinta ni recibe clics. Pero un puntero que pasa despacio de lo visible a lo recortado de su
  propia ventana **no genera `pointerleave`** (ni más eventos): mientras la píldora quiere estar expandida,
  main mira el cursor cada 90 ms (`watchPillPointer`, `isOutsidePill`) y, si está fuera, manda
  `sticky-pill-left`; decide el renderer (solo ratón, no arrastrando), que después ignora un enter en las
  mismas coordenadas: Blink reevalúa el hover en la última posición que conoce.
- **macOS/Linux** (transparentes): lo anima el CSS de `.sticky-pill-surface`. En Linux main ajusta además
  el shape en los extremos, solo para que el hueco no se coma clics.
- **Lado** (`pillSide`): centro del reposo en la mitad derecha de su display → anclada a la derecha y los
  botones salen a la izquierda del título; si no, al revés. En Windows/macOS la ventana reserva hueco a
  **ambos** lados (`pillFrame().bothSlots`), de modo que cambiar de lado al soltar no la mueve; en Linux solo el
  de su lado (un WM puede rechazar una ventana que asome de la pantalla, y la píldora va a 8px del borde).
  `pillStart` (renderer) es el espejo de `pillFrame` + `pillOffset` (main); un test los compara.
- **Anclada a la izquierda la esquina se mueve** al crecer: hay dos triángulos (el de reposo encoge, el
  lejano crece) para no depender de que CSS y región vayan al mismo fotograma.
- **Ancho:** lo mide el renderer (`measurePill`) y lo manda al plegar y en cada cambio de título, fuente o
  tema (`stickyPillSize`); `preload` lo pasa de px CSS a DIP con el zoom («UI text size»). Main conserva el
  borde anclado y la deja dentro de su display (`resizePill`, `resizedRest`; minimizada, al restaurar:
  `pendingSize`). El renderer no cuenta hover hasta que main avisa del fin del plegado
  (evento `sticky-pill-layout`: `{ side, settled }`).
- **Bordes de redimensionar.** Los 5px interiores de la ventana son zona de redimensionar y se comen hover y
  clics. En **Windows no se llama nunca a `setResizable`** en una sticky: `setResizable(true)` conmuta
  WS_THICKFRAME y devuelve **para siempre** la sombra y el contorno que quita `thickFrame: false` (medido en
  Electron 35.7.5: es lo único que lo hace; `setMinimumSize`, `setBounds`, `alwaysOnTop`, `setOpacity`,
  `setShape`, minimizar/restaurar y maximizar no). Por eso la ventana lleva un **margen oculto de 6 DIP**
  alrededor (`pillFrame().margin`): lo visible, expandida incluida, queda en `y = 6..37` de una ventana de
  43 (píldora de 31, `PILL_HEIGHT`), y pegada arriba de la pantalla la ventana está en `y = -6`. Los rects guardados y apilados son siempre
  el visible. En el CSS el margen es `6 / zoom`. macOS/Linux usan `setResizable(false)` **al acabar** el
  plegado (antes bloquea el encogido) y `unfold` lo repone. Maximizar (Win+Arriba) se deshace siempre en
  Windows (`setBounds` no hace nada en una maximizada: ni se arrastraría ni se plegaría) y, en los demás, si
  está plegada.
- **Movida por el sistema:** main relee dónde está (`syncPillFromWindow`) antes de cambiarle el ancho y en cada
  guardado, porque `moved` no salta siempre. En `restore` y en los cambios de display (`onDisplaysChanged`,
  inmediato para la región y a los 500 ms para el resto, porque Windows recoloca las ventanas después)
  `refreshSticky` la relee, la devuelve a la vista si quedó fuera y reaplica la región, que va en píxeles
  físicos; eso no cuenta como movida por el usuario.

**`setStickyBounds`/`getStickyBounds` (nunca `win.setBounds`/`getBounds` a pelo):** a escala fraccionaria
`getBounds` no devuelve lo que se puso (DIP → px → DIP), y reutilizarlo hacía **crecer** la ventana en cada
arrastre. `logicalBounds` recuerda lo puesto y lo que el SO informó justo después, y mientras siga
informando lo mismo vale lo puesto (posición y tamaño por separado).

**Arrastre propio** (`useStickyDrag` + `stickyDrag` → `startStickyDrag`/`endStickyDrag`), en la píldora y en
la cabecera: las zonas `-webkit-app-region: drag` no reciben hover ni clics en Windows. El renderer captura
el puntero (umbral 4px, 10 con dedo o lápiz; `wasDrag()` anula el clic) y main sigue `getCursorScreenPoint()`
con el tamaño **fijo** del inicio (con `setPosition`, cruzar a un monitor de otra escala la haría crecer). Un
dedo o un lápiz no mueve el cursor: el renderer manda su `screenX/screenY` en cada movimiento (DIP, sin zoom;
sin probar con una pantalla táctil real). Se ignora
durante una animación. Acaba con pointerup/cancel/lostpointercapture, blur, cierre, recarga o caída del
renderer; solo al soltar se guarda la geometría y se recalcula el lado. Los botones y `[data-no-drag]` (el
menú de secciones y su backdrop) no lo inician. Excepción: en Wayland sin X11 (`needsSystemDrag`, opt-in en
Electron 35) no hay posición de cursor ni se puede mover la ventana: main añade `&drag=system` al hash y la
cabecera vuelve a ser zona de arrastre del sistema con los botones siempre visibles (allí la píldora no se
puede arrastrar).

**Geometría recordada por PC (`settings.json` → `stickyBounds`):** lógica pura en
`electron/stickyBounds.ts` (tests en `tests/electron/stickyBounds.test.ts`); el cableado en `main.ts`.
Clave = `noteId/sectionId` **con que se abrió** la ventana (`stickyKeys`; el mismo par que
`startupStickies`, así una sticky de arranque encuentra su geometría tras reiniciar; cambiar de sección
en el sitio no cambia la clave). Cada entrada guarda `expanded` (últimos bounds desplegada) y/o `folded`
(dónde dejó el usuario la píldora). LRU con tope de 200 entradas (orden de claves del objeto; no se
limpian al borrar notas). Local, nunca se sincroniza (los monitores son de cada máquina).
- **Cuándo se guarda:** al **soltar un arrastre** (`endStickyDrag`) y en los demás puntos inmediatos
  (`rememberStickyBoundsNow`: cancela el pendiente y guarda ya): al plegar (bounds desplegados), al
  desplegar (píldora) y en `close`. Además, tras `moved`/`resized` (redimensionar por los bordes,
  Win+Mayús+flecha…; solo Windows/macOS) con **debounce final por ventana de 400 ms**
  (`createKeyedDebounce` en `stickyBounds.ts`, `scheduleRememberStickyBounds`): en macOS `moved` es alias de
  `move` y salta **continuamente** (y con los movimientos programáticos); sin debounce serían decenas de
  reescrituras in-place de `settings.json`, que guarda PAT, refresh token y DEK (más riesgo de lectura rota
  por el CLI). Los guards se evalúan **al disparar** el timer, no al programarlo; `closed` lo cancela. Nunca
  durante una animación (`stickyAnimations`) o un arrastre (`stickyDrags`), con la ventana minimizada
  (Windows reporta `-32000`), antes de colocarla (`stickyWindows`) ni si el rect no sería restaurable (ver
  visibilidad), para no pisar un sitio bueno.
- **Píldora: solo si el usuario la movió.** Se guarda el rect **en reposo**. `FoldedPill.settled` = dónde la
  dejó la app (fin del plegado, o un cambio de ancho); solo si `rest` difiere (>2 px, `rectChanged`) se
  recuerda como su sitio: una píldora que se quedó en la pila no guarda nada, la renombren o la expandan, y
  sigue apilándose. No hay "olvidar": arrastrarla a la esquina guarda ese sitio.
- **Cuándo se aplica:** al plegar (`placePill`), si hay `folded` va ahí **con el ancho de hoy**, conservando
  el borde derecho si el centro de lo guardado está en la mitad derecha de su display y si no el izquierdo
  y acotada a ese display, que una que asomaba podría quedar fuera al estrecharse (`restoredPillRest`; así un
  `folded` de versiones anteriores, 220px o redimensionado, vale sin migrar); si
  no, a la pila de la esquina (`stackedPillRest`: alineada por la **derecha** a 8px del borde, 3px entre
  píldoras visibles, debajo de la más baja de esa columna, que se reconoce por el borde derecho porque los
  anchos difieren). Se calcula **antes** de añadir la ventana a `foldedPills`. La protección contra solapes
  es **solo en un sentido**: una píldora por defecto se coloca debajo de la más baja de la columna, incluida
  una recordada que esté ahí; pero una recordada va a su sitio **sin mirar** qué hay. Al abrir
  (`ready-to-show`), si hay `expanded` se usa (con mínimo 200×200) en vez de la cascada
  `getStickyInitialPosition`.
- **Fallback al sitio por defecto:** si el rect ya no es visible (`isRectVisible` contra los
  `display.bounds` —no `workArea`: la sticky es always-on-top y puede quedar sobre la barra de tareas—:
  ≥50 % dentro de **un** display y su borde superior, el asa de arrastre, en él; monitor desconectado →
  no) o si otra ventana abierta con la **misma clave** ya está (la misma sección abierta dos veces;
  `stickyKeyInUse`) en `stickyWindows` (abrir) / `foldedPills` (plegar).

**Estado plegado recordado (`isFolded` en la misma entrada de `stickyBounds`):** solo se guarda `true`
(ausente = desplegada; `withStickyBounds(…, { isFolded: false })` lo borra y descarta la entrada si queda
vacía). `rememberStickyFolded(key, folded)` (solo escribe si cambia) se llama al plegar (`true`), al
desplegar (`false`) y al abrir una sticky **desplegada** (`false`, salvo que otra ventana de la misma
clave siga plegada en `foldedPills`), así refleja cómo se dejó por última vez.
- **Solo se restaura en el arranque:** `createStickyWindow(…, { restoreFolded: true })` solo desde las
  `startupStickies` del modo startup; abrir una sticky a mano desde la app la abre siempre desplegada.
- **Abrir ya plegada** (sin animación): el ancho es el del título y solo el renderer sabe medirlo, así que
  main **no la muestra** hasta tener el primer pintado y una medida con `ready` (el título de la nota, no
  «Loading»), con tope de 3 s (`OPENING_PILL_TIMEOUT_MS`; pasado, se muestra con lo que haya y se adapta a
  la vista). Entonces (`showPill`) calcula el rect desplegado igual que en una apertura normal (recordado
  `expanded` o cascada 300×300) y lo guarda **solo** en `prevBoundsMap` (lo que usará `unfold`); la ventana
  va directa a la píldora (`placePill` + `settlePill`). El tamaño de la píldora nunca pisa `expanded`
  (mientras está plegada, `rememberStickyBounds` solo toca `folded`) y desplegar vuelve al tamaño normal.
- **Renderer:** main añade `&folded=1` al hash; `StickyApp` inicializa `isFolded` con
  `isStickyHashFolded` (`lib/stickySectionMenu.ts`, testeado) para pintar la píldora desde el primer
  render. Mientras carga, está cifrada sin desbloquear o la nota no existe, la píldora muestra el título de
  esa pantalla (Loading / título / Not found) y desplegar la revela. El hash sigue el estado
  (`stickyHashWithFolded` en fold/unfold, y `stickyHashWithSection` conserva el parámetro), de modo
  que una recarga de la ventana plegada muestra la píldora en vez de la UI desplegada dentro de la
  ventana pequeña.

**Transparencia dependiente de plataforma:** en **Linux/macOS** la ventana es `transparent: true`
(`backgroundColor: '#00000000'`) y la forma la da el CSS. En **Windows** se crea **opaca**
(`transparent: false`, `backgroundColor: '#1e1e1e'`) a propósito: `transparent: true` dejó de
componerse bien tras las actualizaciones de Windows 11 (24H2/25H2) y la ventana quedaba casi
invisible; como allí la forma ya la aporta `setShape()` (el DWM ignora `border-radius` al perder el foco),
la transparencia era redundante. Ver el comentario en `createStickyWindow()`. También ahí:
`thickFrame: false` (quita la sombra y el contorno del sistema, que ignoran la región y se verían alrededor
de la píldora; los bordes siguen redimensionando), `hasShadow: false` en macOS (la sombra de una ventana
transparente no sigue a su contenido) y `acceptFirstMouse` (macOS: el primer clic ya despliega).

**Región (`applyStickyShape`, solo Windows):** `roundedRegion` = tiras horizontales con un radio **por
esquina**. Desplegada, la ventana entera con radio 8 (`STICKY_RADIUS`, el de `.sticky-note`); plegada o
animando, lo que diga `stickyClips`. Una ventana opaca no baja de **39px** de alto en Windows (el SO recorta
el `setBounds`): con la UI reducida, la de la píldora (31 + 12 con el zoom a 1) queda más alta de lo pedido; por eso nada usa el
tamaño de la ventana como el de la píldora, y `.sticky-pill` pinta su fondo en toda la ventana. Lo que asoma
un fotograma mientras la ventana crece más deprisa que el pintado es el `backgroundColor` de la ventana: el
renderer lo pone al color del tema (`useStickyBackground` → `stickyBackground`: `--bg-0` plegada,
`--bg-editor` desplegada; solo Windows, en las transparentes lo taparía todo), y el `#1e1e1e` queda solo
hasta el primer pintado. La región va en píxeles físicos: se reaplica en `resize`, `moved`, al cambiar de
escala en un arrastre y en los cambios de display.

**Cambiar de sección en el sitio (`SectionSwitcher` en `StickyApp.tsx`):** con 2+ secciones el nombre
de la sección de la barra de título es un botón que abre un menú con todas las secciones
(orden `note.sections`; en una nota cifrada desbloqueada, las `unlockedSections`, que siguen en solo
lectura; las `aiHidden` se listan igual). Regla de visibilidad pura en `lib/stickySectionMenu.ts`
(`showStickySectionName`, tests en `tests/lib/stickySectionMenu.test.ts`): el nombre `New`/`Main` solo
se oculta si la nota tiene una única sección (la píldora plegada no lo muestra nunca).
Elegir otra sección: `flushPendingEdits(noteId)` **antes** de `setSectionId` (el raw guarda en la
sección capturada al programar —y usa `noteId/sectionId` como target del debounce—; el `Editor` rich
va keyed por sección), el buffer raw arranca con el texto nuevo (el textarea va keyed por sección:
scroll arriba y sin undo nativo hacia la otra sección) y el hash se reescribe con
`history.replaceState` (`stickyHashWithSection`) para que una recarga reabra la sección mostrada. El
main no sabe qué sección muestra cada sticky (sin IPC); el hash solo cubre la recarga de esa
ventana: al reiniciar la app, las stickies de arranque se abren con su sección configurada. Cierre:
Escape/Tab (devuelven el foco al trigger), clic fuera (backdrop transparente sobre toda la ventana, barra
incluida; va en `[data-no-drag]`: pulsarlo no arrastra la ventana ni mueve el foco), blur de la ventana o al elegir. Teclado: listener de `window` mientras
está abierto (flechas con wrap, Home/End vía `menuNavIndex`); Enter/Espacio son la activación nativa
del botón del ítem. **Foco tras elegir otra sección** (ratón o teclado): al contenido de la nueva —
el `Editor` rich se autoenfoca al montar; el textarea raw/solo lectura lo enfoca un efecto sobre
`section.id` (flag `focusContentRef`, caret al inicio). Elegir la sección actual no cambia nada y
cierra como Escape (con teclado, foco al trigger: `click` con `detail` 0 = teclado). Al re-keyear el
buffer raw se resetea también `rawComposingRef` (un textarea desmontado a mitad de una composición IME
no dispara `compositionend`).

## Ventanas de sección ("Open in new window")
BrowserWindows extra (`createSectionWindow()` en main) que cargan la app con
`#section-window?noteId=…&sectionId=…` → `SectionWindowApp`: barra de título propia (Nota · Sección,
minimizar/maximizar/cerrar vía IPC — `window:maximize` actúa sobre la ventana emisora) + `NoteEditor`
(`standalone`: oculta "note overview" y "export", que necesitan el shell principal) en un único panel
fijo. Normal (no `alwaysOnTop`), redimensionable, frameless; `close` la destruye. Se abren desde el
menú contextual de sección (esa sección), el menú contextual **de nota** (no hay ventana "de nota": es
la misma, que ya muestra la nota completa con sus tabs; se abre en la sección en que se abriría la nota
—`activeSectionByNote[noteId]` si sigue existiendo, si no la primera—, mismo orden que `NoteEditor`) y
la paleta (sección del panel activo, `getActiveSectionTarget()`); a
propósito NO desde el menú ⋯ del editor, y nunca para notas cifradas (ver "Sync entre ventanas":
si llega una, `EncryptedReadOnlyView` la muestra en solo lectura). La sección "en que se abriría la
nota" la calcula `noteOpenSectionId()` (`src/lib/noteDragOut.ts`), compartida por el menú de nota y el
arrastre de abajo.
- **Arrastrar una nota fuera de la ventana** (`src/components/openNoteWindowOnDragOut.ts`): en el
  `dragend` de una fila de nota de la barra lateral (`handleNoteDragEnd`) o de la vista de contenido
  (listener `dragend` en captura de `ContentView`, que corre antes que el de la fila y ya limpiaba
  `dragIdsRef`), si `dataTransfer.dropEffect === 'none'` (nadie aceptó el drop: ni un destino nuestro
  ni otra app) y el punto de suelta cae fuera de la ventana (`isDragEndOutsideWindow`: deben coincidir
  el test de viewport —`clientX/Y` fuera de `innerWidth/Height`— y el de pantalla —`screenX/Y` fuera
  de `window.screenX/Y + outerWidth/Height`—; un dragend todo a 0,0 se trata como no fiable), abre la
  ventana de sección con `openSectionWindow(noteId, sectionId, { nearCursor: true })`. Solo con UNA
  nota (multiselección de la vista de contenido → nada) y nunca cifradas. Con `nearCursor`, main la
  coloca con `screen.getCursorScreenPoint()` (el puntero sigue donde se soltó; en DIP, sin depender
  del zoom de "UI text size" que escala las coords del DOM) y `placeWindowAtPoint()`
  (`electron/windowPlacement.ts`: centrada en el puntero, barra de título bajo él, dentro del
  `workArea` de `getDisplayNearestPoint`); si ya hay ventana en esa nota+sección solo se enfoca (no se
  mueve). Límites: cancelar con Esc fuera de la ventana también da `dropEffect 'none'` → abre;
  si la plataforma da el dragend a 0,0 (el mismo caso que cubre `SidebarShell`) → nunca abre; si otra app acepta texto (`text/plain`;
  en macOS el Finder/escritorio crea un clipping) no se abre ventana.
- **Una por nota+sección:** main guarda `sectionWindows: Map<BrowserWindow, {noteId, sectionId}>`; el
  renderer informa de la sección actual (`window:section-window-target`) y la refleja en el hash
  (`history.replaceState`), así reabrir la misma sección enfoca la ventana y una recarga vuelve a ella.
- **Rol de ventana:** `App` fija `setWindowRole('section')` antes del primer render. En ese rol el store
  no lee/persiste `uiState` (`saveUiState` no-op), no programa alarmas, no poda notas vacías y, si la
  nota desaparece, el panel se vacía (estado "note not found") en vez de saltar a otra nota. No monta
  `TitleBar` (comprobación de updates, botón de sync) ni los listeners de IA. Sync GitHub/Cloud,
  indexado IA, auto-update y motor de alarmas viven en main y no dependen de la ventana. La ventana
  de chat despegada (`#ai-chat`, ver `ai.md` → Chat en el editor) reutiliza este mismo rol `'section'`.
- La ventana **sigue a su panel** (no al hash): un clic en una pill de relación hacia otra nota navega
  dentro de la propia ventana (con un `noteId` fijo el editor quedaría en una sección de otra nota).
- Recibe `notes-updated` como cualquier ventana (filtrado por `windowId`) y carga grupos, plantillas
  (necesarias: "Save as template" reescribe `templates.json` entero) y colores de sección. Tiene su
  propio handler de atajos (`Ctrl+T/W/M/F/S/G`); no hay paleta ni `Ctrl+N`. También escucha
  `groups-updated` (metadatos de grupos cambiados por el CLI, ver "fs.watch de cambios externos").

## Recuperación de fallos del renderer
`render-process-gone` / `unresponsive` recargan la ventana automáticamente (común tras
suspender/reanudar). `powerMonitor.on('resume')` reemite `notes-updated` con delays escalonados
(1.5s…30s) por si el FS o el renderer tardan en recuperarse.

Complementariamente, un **React error boundary** (`src/components/ErrorBoundary.tsx`) envuelve como
componente más externo ambas ramas de `App.tsx` (principal y sticky). Una excepción de render que
antes desmontaba todo el árbol y dejaba la ventana en blanco (sin poder moverla ni cerrarla, al ser
frameless) ahora muestra un fallback a pantalla completa. Como las ventanas son frameless, el
fallback **incluye su propia barra arrastrable + minimizar/cerrar** (`window.noteflow.minimize()` /
`.close()`, mismo estilo que el `StickyTitleBar`) además de un botón "Reload"
(`window.location.reload()`); si no, volveríamos a una ventana inmanejable.

## Memoria del renderer: crecimiento del heap de V8 acotado (`electron/v8Flags.ts`)
`main.ts` añade el switch de Chromium **`js-flags` = `--heap-growing-percent=30`** en el nivel superior
del módulo (antes de `ready`), justo después del single-instance lock y solo si se obtuvo. Llega a
**todos los renderers** (ventana principal, stickies, ventanas de sección, chat) y **solo a ellos**:
el proceso main no cambia (su V8 ya está inicializado) y tampoco lo reciben el proceso GPU, el
servicio de red, el `utilityProcess` del índice de IA ni el CLI (que se lanza con su propio argv).
`rendererJsFlags()` es pura y testeada (`tests/electron/v8Flags.test.ts`): conserva los flags que
vengan por línea de comandos (separados por espacios o por comas) y no pisa un
`--heap-growing-percent` explícito. Sirve para probar otro valor sin recompilar:
`NoteFlow.exe --js-flags=--heap-growing-percent=60` (`=0` vuelve al factor dinámico por defecto de
V8). Ojo al comparar medidas: un `--js-flags` pasado así en el arranque lo lee también el proceso
main, cosa que en producción no ocurre.

**Por qué (medido el 2026-11-15, Electron 35.7 / V8 13.4, 48 notas reales, ventana 1440×920;
"memoria" = working set privado, lo que enseña el Administrador de tareas, sumando los procesos):**

| Escenario | Sin el flag | Con `--heap-growing-percent=30` |
|---|---|---|
| Recién arrancada, en reposo | ~170 MB | ~170 MB |
| Pico tras 60 cambios de sección/nota seguidos | ~500 MB (renderer ~355) | ~300 MB (renderer ~160) |
| 30 s después, en reposo | ~405 MB (renderer ~270) | ~255 MB (renderer ~120) |
| GC mayores durante esos 60 cambios | 6 | 63 |
| Pausa de GC en el hilo principal: total / máxima | 67 ms / 6 ms | 222 ms / 9 ms |
| Los mismos 60 cambios a ritmo humano (uno cada ~1,6 s): reposo | ~340 MB (renderer ~210) | ~236 MB (renderer ~110) |

- **El heap de JS no era el problema** (15 MB al arrancar, ~26 MB tras navegar). Lo que se inflaba era
  el **heap de Blink (Oilpan)**: ~8 MB vivos dentro de ~190 MB reservados.
- **Mecanismo.** V8 programa juntos su heap y el de Blink ("unified heap") y deja crecer el conjunto
  por un factor dinámico que en heaps pequeños como el nuestro llega a **×4** antes de recolectar.
  Cada cambio de sección genera mucha basura de Blink (estilo/layout/pintado de las transiciones del
  mapa de secciones del editor y de la fila de nota del sidebar: 60–100 pasadas de layout y ~3.000
  repintados por cambio) y, con tan pocos GC, esa basura se acumula. Cuando por fin se recolecta, las
  páginas vacías pasan al **pool de páginas de Oilpan**, que **no se devuelve al sistema**: así que la
  memoria en reposo queda fijada por el **pico** de basura, no por lo que la app usa.
- **Con factor 1,3** (el modo "conservative" que Chrome aplica en equipos con poca memoria) el GC
  salta más o menos una vez por cambio de sección, la basura no llega a acumularse y el pool se queda
  en ~6 MB. El coste son GC más frecuentes pero concurrentes/incrementales: pausas de 3–9 ms, por
  debajo de un fotograma.
- **Lo que NO devuelve esa memoria una vez inflada** (probado, no reintentar): un GC forzado desde
  DevTools/CDP (`HeapProfiler.collectGarbage` no es un GC "memory-reducing"), `webFrame.clearCache()`
  (manda presión de memoria crítica al renderer, pero como la ventana principal lleva
  `backgroundThrottling: false` Chromium la considera siempre en primer plano y la degrada a
  moderada), y ocultar la ventana en la bandeja o dejarla minutos en reposo. Por eso la solución es
  impedir el pico, no limpiar después.
- **Alternativas descartadas:** `--optimize-for-size` (reposo ~241 MB, pero 330 scavenges y ~900 ms
  de pausas en la misma prueba, y además cambia decisiones del compilador), `--heap-growing-percent`
  de 60/100 (reposo ~267/~295 MB), recargar el renderer mientras está oculto (pierde estado de la UI)
  y reactivar `backgroundThrottling` (está desactivado a propósito en la ventana principal: con él
  activado el renderer podía caerse tras suspender el equipo o tras mucho rato oculto — comentario en
  `createWindow`, `electron/main.ts`).
- **Alcance de lo medido.** Las pausas de GC (3–9 ms) están medidas navegando entre secciones/notas y
  tecleando. El cerebro 3D, un chat largo en streaming o notas muy grandes no se han medido con el
  factor fijo; si alguno mostrara tirones, el primer sospechoso es este flag (probar con
  `--js-flags=--heap-growing-percent=0`).
- **Suelo en reposo (~170 MB recién arrancada):** renderer ~60–68, proceso GPU ~55, main ~44 (~33
  tras su primer GC), servicio de red ~7. Es en su mayoría coste fijo de Electron; las notas apenas
  pesan (heap JS ~15 MB). Cada ventana extra (sticky, sección, chat) es otro renderer.
- **Cómo medir / comprobar.** El flag está aplicado si la línea de comandos del proceso
  `--type=renderer` contiene `--js-flags=--heap-growing-percent=30`. Para el desglose por tipo de
  memoria: `contentTracing` con la categoría `disabled-by-default-memory-infra` (volcado `detailed`)
  y mirar en el renderer `blink_gc/main/heap` → `allocated_objects_size` (vivo) frente a
  `committed_size` y `pooled_size`. `app.getAppMetrics()` da el working set por proceso.
