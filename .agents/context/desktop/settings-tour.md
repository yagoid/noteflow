# Ventana de Ajustes y tour «What's new»

## Ventana de Ajustes unificada (`src/components/Settings/`)
El ⚙ del TitleBar abre `SettingsModal` (overlay in-app, NO un BrowserWindow): split **nav
izquierda + panel derecho**, una sección por panel (un `.tsx` por panel en
`src/components/Settings/`). El orden canónico de la nav es el array `NAV` de `SettingsModal.tsx`:
**grupos** (`preferences`/`services`/`notes`/`help`, título en `settings.navGroups`) con sus
entradas (icono + id; las labels salen del diccionario i18n por id) — no se duplica aquí. La **sección por
defecto es `general`** (la primera de la nav): el default vive en dos sitios y deben ir a la par —
la prop `initialSection` de `SettingsModal` y el `useState<SettingsSection>` del `TitleBar` (que es
quien la abre; la paleta de comandos solo cambia esa sección vía eventos).
Sustituyó al antiguo dropdown del titlebar y a los modales sueltos (eliminados);
`ExportImportModal` se conserva y se lanza desde el `DataPanel` por callback. Tamaño **fijo
proporcional** `w-[min(1040px,94vw)] h-[min(760px,92vh)]`. Cada panel gestiona su propio
estado/efectos. El `CommandPalette` dispara los mismos eventos de siempre
(`noteflow:open-shortcuts/-startup/-github-sync/check-for-update/-export/-import`) y el TitleBar
los reinterpreta para abrir la ventana en la sección correcta (export/import siguen abriendo el
flujo `ExportImportModal` directo). Mismo bus para cualquier superficie **sin navegación propia**
que necesite llevar a Ajustes: `noteflow:open-account` abre Ajustes → Cuenta (hoy sin emisor: el panel
de IA del Cerebro lo usaba para iniciar sesión, y desde el rediseño de planes el detalle de NoteFlow AI
lleva el inicio de sesión inline, `SignInInline`). Los paneles que viven dentro de Ajustes navegan con
`SettingsNavigate` (`section` + un `SettingsIntent` opcional, p. ej. `{ offer: 'cloud' }` para abrir el
detalle de un plan; ver `.agents/context/monetization/managed-ai.md` § "Bloque de planes").

**Lenguaje visual compartido (`src/components/Settings/ui.tsx`) — úsalo en cualquier panel nuevo.**
Los 13 paneles repetían a mano el estilo de sus encabezados y botones, y la jerarquía se había
perdido (títulos casi invisibles en `text-text-muted/70`, botones "fantasma" que eran solo texto).
La fuente única de verdad ahora es:
- **`<SectionTitle>`** — encabezado de subsección: `text-xs font-mono font-semibold text-text
  truncate`, en **caja normal** (sin `uppercase`/`tracking`; el copy i18n va en caja de frase).
  **Nunca lleva línea debajo**: en Ajustes los divisores van **antes** del título (entre
  secciones), no después. **Sin icono delante.** Props: `children` y `action?` (slot a la
  derecha para acciones de la subsección, p. ej. los "Theme default" de Appearance).
- **Divisores entre secciones = `.settings-rows`** (`src/index.css`): el contenedor del panel lleva
  `className="settings-rows space-y-6"` y cada bloque es un **`<section>` hijo directo**; la regla
  `.settings-rows > section + section::before` pinta una línea tenue en el hueco, encima del título
  de la sección siguiente. `section.settings-row-break` da un corte mayor (línea a todo el ancho y
  más aire) para separar grupos (p. ej. Feedback). Lo usan General, Editor, Appearance (columna de
  controles), Data, Startup, Shortcuts, Tutorial y About. Un bloque que no sea un `<section>` hijo
  directo en el DOM (p. ej. un `<div>`, o un `<section>` dentro de otro wrapper) **no** recibe
  divisor, y un hermano que no sea `<section>` en medio corta el `section + section`.
- **`settingsButtonClass`** — cuerpo del botón **secundario** (el default): `bg-surface-2 border
  border-border text-text hover:bg-surface-3` + estados `disabled`. **No** incluye tamaño/padding/
  rounded: cada llamada mantiene los suyos, pero **todos los botones de acción de Ajustes van a `rounded-lg`** (incluidos primarios y destructivos; no los segmentos, tarjetas seleccionables ni iconos sin fondo). En temas oscuros `.settings-btn` (`src/index.css`) aclara el relleno con un velo del color de texto. Los botones **primarios** (`border-text/20`, en Account/
  Cloud/Sync) y los **destructivos** (rojo) conservan su propio color — la distinción es intencional.
- **`settingsRaisedButtonClass`** — el mismo botón pero con `bg-surface-3`, para los que van **sobre
  una tarjeta `surface-2`** (las filas de Templates), donde un fill `surface-2` desaparecería.
- **`<SettingsSegmented>`** — elegir **una de pocas opciones** a la vista: pista `surface-2` con
  borde y la opción elegida en una píldora `surface-1` (`role="radiogroup"` con `aria-label` +
  botones `role="radio"`/`aria-checked`). Lo usan el idioma (General), el tipo de feedback (About) y
  las opciones de **Agent tasks** en IA (*When finished*, *Several tasks*, *Git commit*; desde
  2026-11-23 — antes eran un botón que alternaba entre dos textos separados por `/`). Para listas
  largas (Run with, Model, Effort) se sigue usando `<select>`.
Jerarquía resultante: título de la sección activa (`SettingsModal`, `text-sm font-semibold`, sin
regla) → `SectionTitle` de cada subsección → etiqueta `text-text` + su hint a `mt-1` →
contenido. Los contenedores de panel van a `space-y-6`. Toggles/switches, swatches de color y
tarjetas seleccionables (tema/fuente/backend) **no** usan estas clases: tienen su propio lenguaje.
Todo en **tokens del tema** (`surface-*`, `border`, `text`, `text-muted`) — nunca colores
hardcodeados, o se rompe en alguno de los 14 temas.

## Tour "What's new" / tutorial (`src/components/WhatsNew/`)
Popup grande de diapositivas (clip en bucle de la propia app dentro de un "marco de ventana" +
título + texto + chips de atajos) que sale **solo en la ventana principal** tras arrancar si hay
diapositivas que este dispositivo no ha visto. Piezas:
- **Datos:** `whatsNewSlides.ts` — array `WHATS_NEW_SLIDES` (**su orden = orden de presentación**):
  `id`, `since` (versión que la añadió), icono lucide, `accent` (una CSS var del tema:
  `accent|accent-2|accent-3|cyan|purple|red` → se ve bien en los 14 temas), `i18nKey`, `keys`
  (`{id, combo}`; `combo` son tokens crudos que `keyLabel` resuelve por plataforma → ⌘/⌃ en macOS)
  y, en `more` y en las diapositivas de versión, `extras` (la rejilla de chips). El texto vive en el namespace i18n
  `whatsNew` (`slides.<id>.{title,body}`): los `{placeholders}` del cuerpo son los `keys[].id` de
  esa diapositiva y se pintan como `<kbd>` inline (test en `tests/lib/whatsNew.test.ts` que lo
  comprueba en EN y ES) — **nunca** escribir "Ctrl+…" literal en el copy.
- **Lógica pura:** `src/lib/whatsNew.ts` (saneo/unión de ids vistos, qué presentar, navegación,
  resolución del media) + `tests/lib/whatsNew.test.ts`. Main tiene su copia del saneo en
  `electron/whatsNewSeen.ts` (rootDir separa `electron/` de `src/`; el test compara ambas).
- **Persistencia:** `settings.json` → **`whatsNewSeen: string[]`** (local por dispositivo, no se
  sincroniza: cada máquina ve su tour). IPC `whats-new:get-seen` → `{seen, disabled}` y
  `whats-new:mark-seen(ids)` (unión saneada; solo escribe si cambia). Estado en
  `src/stores/whatsNewStore.ts` (`seen`, `tour`, `openStartupTour`, `openFullTour(startId?)`,
  `markSeen` optimista).
- **Qué se presenta** (`planStartupTour`): nada visto → **todas** (menos las de versión) en modo `discover` (cabecera
  "Discover NoteFlow"); algo visto → **solo las no vistas** en modo `new` ("New in NoteFlow
  v{version}", versión de `app:get-version`). Ids guardados de diapositivas que ya no existen
  cuentan como "ha visto algo". Sin pendientes → no sale.
- **Diapositivas de versión** ("release recaps", `release: true` en `TourSlideRef`): no se pueden
  grabar vídeos de todo lo que trae una versión, así que lo que no tiene diapositiva propia va en
  **una por versión**, id **`release-X-Y-Z`** (`since: 'X.Y.Z'`), con la misma rejilla de chips
  desplegables que `more` (copy en `whatsNew.slides['release-X-Y-Z']` + un chip por novedad en
  `whatsNew.extras`/`extrasInfo`). Va **justo después de las diapositivas de su versión** y antes de
  `more` (la de la versión siguiente, detrás de la anterior). Cuándo se ve:
  - `new` (actualización): como cualquier pendiente; por el orden del array cierra el lote de su
    versión.
  - `discover` (instalación nueva): **no se muestra** ("también nuevo en la v2.3" no dice nada a quien
    no usó la 2.2), pero `planStartupTour` la devuelve en **`skippedIds`** y `openStartupTour` la
    marca vista al abrir, para que no salga sola en el siguiente arranque. Si tras quitarlas no queda
    nada que enseñar, no se abre (nunca un tour vacío).
  - A mano (`planFullTour`: "Play full tour" y la paleta): **excluidas** del tour completo; abrir la
    tarjeta de una (`startId` = un recap) abre un tour **solo con esa diapositiva**, y la cabecera usa
    `titleNew` con su `since` (`recapVersion`) en vez de "Discover NoteFlow".
  **Al preparar un release**, añade `release-X-Y-Z` con los chips de lo que no tiene vídeo (cada
  `extrasInfo` = qué hace y **dónde está de verdad**: ruta de Ajustes, botón, si es solo Cloud /
  NoteFlow AI, si es beta; compruébalo en el código) y añade el id a `WHATS_NEW_SEEN` de
  `scripts/whats-new-capture.cjs` (no a `CLIP_IDS`: no tiene clip). Un chip va en una sola diapositiva
  (lo comprueba el test).
- **Marcado como visto:** cada diapositiva se marca **en cuanto se muestra** (un cierre/crash a
  mitad conserva el progreso) y al cerrar/saltar un tour de arranque se marca **todo el lote**
  (no vuelve a salir). Abierto a mano (modo `replay`: Ajustes → Tutorial o la paleta, "What's new
  / Tutorial") solo marca lo que se ha visto de verdad.
- **Disparo** (`WhatsNewHost.tsx`, montado en `MainApp` fuera de la rama sticky → nunca en
  sticky/ventana de sección/chat): tras el **primer `loadNotes()`** (transición `isLoading`
  true→false vía `subscribe`; el efecto del hijo corre antes del `loadNotes` del padre, así que no
  se la pierde) + **700 ms**; si la ventana arrancó **oculta** (autostart al tray) espera a
  `visibilitychange`; si hay **otro modal** abierto (cualquier overlay `fixed inset-0` con
  `bg-black/…`, o la paleta) reintenta cada 1 s y se rinde en ese arranque a los 2 min. Un modal
  nuevo de la app debe seguir ese patrón de backdrop para que el tour lo respete.
- **Kill switch:** env **`NOTEFLOW_DISABLE_WHATS_NEW=1`** (leído en main y devuelto como
  `disabled`) apaga solo el popup de arranque; lo usa `scripts/update-e2e.cjs`, cuyo perfil limpio
  si no taparía el botón de update del titlebar.
- **Capa y teclado:** `.wn-root` es `z-70` (encima de Ajustes, `z-50`, porque se abre desde ahí y
  Ajustes sigue abierto debajo). Mientras está abierto, **ninguna tecla llega a lo de detrás**:
  listener `keydown` en **captura de `window`** que hace `stopImmediatePropagation()` de **todas**
  las teclas (←/→/Enter/Esc/Tab las gestiona; el resto solo se corta). Sin eso, p. ej. `Delete`
  con el foco en un botón del tour llegaba al listener del editor (`NoteEditor`, borrar nota) y abría
  su confirmación detrás del tour. Cortar la propagación no anula las acciones por defecto, así que
  Enter/Espacio sobre un botón enfocado siguen pulsándolo. Los listeners de captura de `window`
  registrados **antes** (aceleradores de `App.tsx`, Ctrl+Tab de `NoteEditor`) corren igualmente
  primero: se apartan porque el root lleva **`data-own-keys`**, así que el foco **tiene que
  quedarse dentro del diálogo**. Ojo: Chromium manda el foco a `<body>` **sin** `focusin` cuando el
  elemento enfocado se vuelve `disabled` o se desmonta — y en `<body>` esos aceleradores sí actúan
  (p. ej. Ctrl+W abría el "borrar sección" detrás). Por eso: el diálogo tiene `tabIndex={-1}` (un
  click en una zona no interactiva lo enfoca); **Atrás** usa `aria-disabled` (+ guarda en
  `onClick`, `tabIndex -1` y oculto) en la primera diapositiva, nunca `disabled`; antes de cambiar
  de diapositiva, si el foco está en un control que va a desaparecer (Skip al llegar a la última,
  Atrás al llegar a la primera) pasa al botón principal; un `useLayoutEffect` tras cada cambio de
  diapositiva reenfoca el botón principal si el foco no está en un control vivo del diálogo; Tab
  hace de trap (salta los `aria-disabled`); un `focusin` fuera del diálogo devuelve el foco; y el
  backdrop hace `preventDefault` en `mousedown` para que el foco no salga durante el fade de
  cierre. Si aun así una tecla llega con el foco fuera, se anula y se reenfoca (aunque los
  aceleradores de `App.tsx` ya habrán corrido: el arreglo real es que el foco no salga). Cada apertura lleva un `seq` (key del modal y guarda de `closeTour(seq)`): el timer
  del fade de cierre se limpia al desmontar y nunca cierra un tour abierto después.
- **Media:** `src/assets/whats-new/<id>[.<lang>].webm` (VP9, en bucle, sin audio) y póster
  opcional `<id>[.<lang>].png`. Resolución por tipo: **`<id>.<lang>`** (idioma efectivo de la UI,
  `en`/`es`) → **`<id>`** neutro → **fallback animado** (icono grande con anillos, órbitas y
  partículas en el color de la diapositiva, todo CSS). Se cargan con un `import.meta.glob` eager
  `?url` (`whatsNewMedia.ts`): un fichero (o la carpeta entera) que falte **no rompe el build**,
  simplemente no está en el mapa; un `<video>` que falla al cargar también cae al fallback. Vite
  emite cada clip a `dist/assets/` y lo referencia con `new URL(…, import.meta.url)` (vale bajo
  `file://`); la CSP de `index.html` tiene `media-src 'self' data:` (los <4 KB se inlinean como
  `data:`). En cualquier diapositiva con `extras` (`more` y las de versión), sin clip se pinta la
  rejilla de chips dentro del marco; con clip, la rejilla pasa en lista a la columna de texto. Cada
  chip (`ExtrasGrid`, `SlideVisual.tsx`) es un `<button>`
  desplegable (`aria-expanded` + `aria-controls`) en **acordeón exclusivo**: despliega 1–2 frases
  (i18n `whatsNew.extrasInfo.<id>`; sus `{placeholders}` y los de la etiqueta solo pueden ser los de
  `EXTRAS_KEYS` en `whatsNewSlides.ts` —`{split}` = Ctrl/⌘+Click, `{nav}` = Alt+←/→ o ⌘[ / ⌘] en
  macOS—, que se resuelven por plataforma; para otro atajo, añádelo ahí; test en `whatsNew.test.ts`) en
  un panel a todo el ancho bajo la rejilla (filas `0fr → 1fr`; con reduced motion solo fade) que se
  mantiene a la vista dentro de lo que hace scroll (la columna de texto o la propia rejilla), **sin
  pasar nunca del chip abierto**: en un marco bajo (los 8 chips de un resumen de versión) llevar el
  panel entero a la vista sacaba el propio chip por arriba; ahora queda como fila superior y el resto
  del texto está a un scroll. El
  estado vive en el componente: cambiar de diapositiva o cerrar el tour lo remonta plegado. Enter/
  Espacio sobre un chip lo pulsan (el `keydown` del tour deja Enter a cualquier botón que no sea el
  principal) y el Tab-trap los incluye. Los clips los graba `scripts/whats-new-capture.cjs` desde la
  app real (detalle en `.agents/context/release/capture.md` § "Clips del tour What's new"), salvo el de **`mobile`**, que
  compone capturas reales de la app de Android (`scripts/whats-new-mobile-clip.cjs`, mismo §). El de **`agents`** es el único
  que no abre en NoteFlow: un terminal falso con un agente de IA genérico (una página HTML en una
  ventana extra del Electron lanzado, sin nombre ni estética de ningún producto real) recibe una
  petición en lenguaje natural, "ejecuta" `noteflow sections` / `noteflow add` (salida copiada de los
  `out()` reales de `cmdSections`/`cmdAdd`) y luego entra la app, donde la tarea aparece en vivo. El
  `noteflow add` es **simulado**: el script escribe en el dir de notas temporal exactamente los
  ficheros que escribiría el CLI (append a la sección + `note.md` reescrito con el `serializeNoteMd`
  del propio CLI, importado como módulo) y la app lo recoge con su `fs.watch` del dir de notas. El
  CLI real **nunca** se ejecuta durante la captura (`NOTEFLOW_NOTES_DIR` no aísla su sesión de Cloud).
  El de **`agent-tasks`** (v2.3.0) usa el mismo terminal junto a la app: se encolan dos tareas y se
  pulsa Run (interceptado en main: no se abre nada real), el agente "ejecuta" `noteflow task …` y la
  nota muestra en vivo la casilla en curso, el tick y el informe; las escrituras del CLI se simulan
  igual (línea + `agent.md` + `note.md`, con las funciones del propio CLI); al final el botón «agents» de
  la barra de título abre la vista de agentes del cerebro (con otras dos notas demo como proyectos) y desde
  ella se encola una tarea más. Cuatro rótulos numerados explican los pasos. Detalle en `release.md`.
- **Preguntas en la diapositiva** (`ask` en `WhatsNewSlide` → `AskSwitch.tsx`): una diapositiva puede
  preguntar ahí mismo si activar su feature, con un **interruptor grande** bajo el texto. Hoy solo
  `agent-tasks` (`ask: 'agentTasks'`): «Do you use coding agents like Claude Code or Codex?» + el
  interruptor, que es **el mismo ajuste (sincronizado)** que Ajustes → Agent tasks
  (`agentTasksStore.settings.enabled` vía `setSettings`; carga con `ensureLoaded`). Muestra el estado
  real (también al volver a verla) y sirve para apagarlo; la etiqueta cambia «Turn on agent tasks» →
  «Agent tasks are on» y la línea de debajo dice dónde cambiarlo / dónde buscar el robot (copy en
  `whatsNew.agentTasksAsk`). Aspecto: filete lateral del color de la diapositiva (sin caja), la
  fila entera es el `<button role="switch">` y el color solo aparece al estar encendido. Mientras
  cargan los ajustes o se escribe el cambio usa `aria-disabled` (no `disabled`, por la regla del foco
  de arriba); Enter/Espacio lo pulsan como a cualquier botón que no sea el principal. Para otra
  pregunta: un valor nuevo de `ask` y su rama en `AskSwitch`.
- **Enlaces fuera de la app** (`link` en `WhatsNewSlide` = `{id, url}` → `SlideLink.tsx`): una línea
  bajo el texto que abre una URL en el navegador por `window.noteflow.openUrl` (`app:open-url` →
  `shell.openExternal`; solo comprueba que sea `https:`, sin lista de hosts). Hoy solo `mobile`
  (v2.4.0), que anuncia la app de Android y enlaza a su ficha de Google
  Play. Etiqueta en `whatsNew.links.<id>` (EN/ES; el test comprueba que existe y que la URL es https).
  Aspecto: es secundaria al «Next», así que sin caja ni relleno: el texto subrayado en el color de la
  diapositiva con una flecha ↗ y, al lado y en gris, el host al que lleva (para que se vea que sale de
  la app). Es un `<button>` (no `<a>`) para que lo cubran el Tab-trap y la regla de Enter del tour.
  Su clip (`mobile.webm`, neutro) no sale de la app de escritorio, así que esta diapositiva va en
  `WHATS_NEW_SEEN` de `scripts/whats-new-capture.cjs` pero no en `CLIP_IDS` (lo mismo que las
  diapositivas sin clip).
- **Animación** (`index.css` § "What's new" tour, clases `.wn-*`): entrada del modal con easing
  spring + blur; fondo "aurora" (blobs difuminados con `--wn-c` = color de la diapositiva y el
  acento del tema; el cambio de color entre diapositivas se anima porque los elementos transicionan
  su `color`/`background-color`/`box-shadow` computados); transición direccional (`--dx`) con parallax
  media/texto y reveal escalonado (título → cuerpo → chips, que hacen un "press" uno tras otro);
  luz que recorre el borde del marco (un cuadrado con el `conic-gradient` que rota dentro del anillo
  enmascarado). `prefers-reduced-motion`: todo se
  queda en fades de opacidad y los bucles se paran; el clip **no** se reproduce (ni autoplay ni
  loop): se muestra el póster como imagen fija o, sin póster, el fallback estático (`SlideClip`,
  `matchMedia` leído al montar, como `PlanCardBackdrop`). Lo mismo en las
  miniaturas de Ajustes → Tutorial (no se reproducen al hover). Layout compacto (una columna) por debajo de
  760 px de ancho (ventana mínima 700×500 y zoom de UI). La diapositiva vive en **una celda de
  grid de altura definida** (`.wn-deck`/`.wn-slide` con `grid-template-rows: minmax(0, 1fr)`) y la
  columna de texto tiene `max-height: 100%` + `overflow-y: auto`: si no cabe (ventana pequeña, la
  lista de chips de `more` junto a su clip) **hace scroll en vez de montarse sobre el footer**. En
  una columna el media conserva ≥ 110 px y el texto se lleva el resto.
- **Ajustes → Tutorial** (`Settings/TutorialPanel.tsx`): "Play full tour" + una tarjeta por
  diapositiva (miniatura = el clip, que se reproduce al hover o con foco de teclado; fallback =
  icono; badge "New" si no está vista; versión `since`); las de versión van aparte, debajo, en
  "Release notes" (la más nueva primero) y cada una abre solo su diapositiva. El póster de la miniatura es un `<img>`
  **encima** del `<video>` (`ThumbClip` en `SlideVisual.tsx`), no el atributo `poster`: Chromium
  solo pinta `poster` hasta que el vídeo se reproduce por primera vez, y tras un hover (pausa +
  rebobinado) la tarjeta se quedaba en el fotograma 0 del clip, que es **negro** (los clips entran
  con fundido desde negro). El `<img>` se oculta solo cuando el vídeo ya está reproduciendo y
  vuelve al instante al parar. Click → tour completo empezando en esa diapositiva. Con póster, el
  `<video>` de la miniatura **no se monta hasta el primer hover/foco** (el póster lo tapa igual): una
  tubería de vídeo por tarjeta, todas a la vez, pesaba al abrir el panel.
- **Rendimiento (equipos viejos / composición por software) — invariantes:** los bucles infinitos
  solo animan `transform` sobre capas que se pintan **una vez**; nada de filtros ni repintados por
  frame. Si se toca, mantenerlo:
  - **Aurora del tour sin `filter`:** cada `.wn-blob` es un `radial-gradient` que dibuja la elipse
    ya difuminada (caída gaussiana, un stop cada ½ sigma; `--wn-bs`/`--wn-bd` ajustados por blob
    contra el `blur(72px)` real). La caja mide el doble que la elipse (para el borde suave), así que
    posición, tamaño y los `translate` de `wn-drift-*` van a la mitad/al doble respecto a la elipse.
    El color es `color` (`currentColor` en los stops), que sí transiciona. Antes era
    `filter: blur(72px)` en el contenedor con los blobs moviéndose dentro → blur de ~1,1 MP **en cada
    frame** mientras el tour está abierto. Diferencia medida contra el original: ≤ 7 niveles de 255
    en el peor píxel, media < 0,6.
  - **Banner de Ajustes → Tutorial (`.wn-card-aurora`/`.wn-card-blob-*`):** ahí las elipses son
    mucho más planas que el radio del blur y un gradiente no lo reproduce, así que conserva el blur
    real, pero en un `::before` **estático** dentro del elemento que se mueve: Chromium puede
    componerlo sin recalcular el blur (no garantizado con composición por software, pero nunca peor
    que antes). No volver a poner el `filter` en el contenedor.
  - **Luz del marco:** el `conic-gradient` se pinta una vez en `.wn-frame-glow::before` (cuadrado
    del 125 % del ancho, > la diagonal de la caja 3:2) y rota con `transform`; antes se animaba el
    ángulo con `@property`, que repinta el gradiente en el hilo principal cada frame. Si cambia la
    proporción del marco, revisar ese 125 %.
  - **Keyframes de entrada (`wn-modal-in`, `wn-media-in`) acaban en `filter: none`**, no `blur(0)`:
    con `fill-mode: both` un filtro que se queda aplicado mantiene modal y media en una pasada
    offscreen permanente.
  - **Diapositiva saliente:** se remonta (su `key` cambia), así que su clip sería un `<video>` nuevo
    cargando desde el fotograma 0 durante 380 ms; pinta el **póster** (`SlideClip still`).
  - `.settings-content` (scroll de Ajustes) lleva `bg-surface-1` opaco, el mismo color de la
    ventana: en pantallas de DPI estándar Chromium solo compone el scroll de un contenedor con fondo
    opaco; sin él repinta el contenido en cada frame de scroll.
  - **Pendiente / no tocado por cambiar el aspecto:** los `backdrop-filter` a pantalla completa
    (`.wn-backdrop` 10 px, `backdrop-blur-sm` del overlay de Ajustes y del resto de modales) se
    recalculan en la zona dañada en cada frame que cambia algo encima; es probablemente el mayor
    coste que queda.

**Añadir diapositivas en un release:** (1) entrada nueva en `WHATS_NEW_SLIDES` **antes de `more`**
(que cierra el tour completo) con `since` = la versión del release; (2) su copy en
`src/i18n/en/whatsNew.ts` y `es/whatsNew.ts` (`slides.<id>`), con `{placeholders}` = sus `keys`;
(3) el clip `src/assets/whats-new/<id>.en.webm` / `<id>.es.webm` (o `<id>.webm` si no hay texto
de UI visible). Los usuarios que ya vieron el resto recibirán solo las nuevas en el siguiente
arranque. **Nunca** renombrar ni reutilizar un id (lo guarda `whatsNewSeen` y lo usa el script de
captura de clips); para retirar una diapositiva, quitarla del array (su id guardado es inocuo).
