# Barra lateral: rendimiento, modo flotante, grupos y carpetas

- [Carga de notas en batch](#carga-de-notas-en-batch)
- [Rendimiento del sidebar y la búsqueda (escala = miles de notas)](#rendimiento-del-sidebar-y-la-búsqueda-escala--miles-de-notas)
- [Sidebar flotante (mini-vista + panel superpuesto)](#sidebar-flotante-mini-vista--panel-superpuesto)
- [Peek de grupo colapsado (`Sidebar/GroupPeek.tsx`, `lib/groupPeek.ts`)](#peek-de-grupo-colapsado-sidebargrouppeektsx-libgrouppeekts)
- [Sidebar: grupos y carpetas (Índice con guías)](#sidebar-grupos-y-carpetas-índice-con-guías)
- [Grupos archivados](#grupos-archivados)

## Carga de notas en batch
`loadNotes()` usa `fs:read-all-notes` (un solo IPC, con reintentos ante FS no listo en Windows
al despertar/arrancar). Crítico para el tiempo de arranque con muchas notas.

## Rendimiento del sidebar y la búsqueda (escala = miles de notas)
Dos invariantes para que el sidebar siga fluido con muchas notas — fáciles de romper sin querer:
- **Búsqueda cacheada (`src/lib/searchUtils.ts`):** `getNoteSearchIndex(note)` normaliza
  título/tags/nombres/cuerpos de sección **una vez por versión de nota** y los guarda en un
  `WeakMap` keyed por el **objeto `Note`**. Como `updateNote` siempre crea un objeto nuevo al
  editar, la entrada se invalida sola (y la vieja se recolecta con el objeto). Toda búsqueda sobre
  el cuerpo (`Sidebar.notes`, `notesStore.getFilteredNotes`, `CommandPalette`) debe ir por esta
  caché vía `getNoteSearchIndex`/`noteMatchesQuery` — **nunca** re-`normalize()` el contenido entero
  por tecla (era O(texto total) por carácter).
- **Filas memoizadas (`Sidebar.tsx`):** cada nota se pinta con `NoteRow` (`React.memo`). Para que la
  memoización aguante, a `NoteRow` solo se le pasan **props estables/primitivas** y un objeto
  `handlers` de **identidad fija** (`useMemo([])`) que delega a un `rowApiRef` refrescado en
  `useLayoutEffect` cada render (closures frescos que leen `items`/`noteOrder`). Así, al teclear en
  el editor (que dispara `updateNote`) solo se re-renderiza la fila de la nota editada, no todas.
  **No pasar callbacks recreados por render a `NoteRow`** (rompería el memo y volvería el storm).
- **Pendiente:** virtualización real (windowing de filas fuera de pantalla) — aún se montan todas
  las filas en el DOM; el árbol anidado con grupos/carpetas colapsables + drag&drop lo hace no
  trivial.
- **Mini-vista del sidebar flotante:** sus filas se derivan en `Sidebar` (un `useMemo` más sobre
  `items`, solo mientras flota) y `SidebarShell` las guarda **solo si cambia su firma**
  (`miniRowsSignature`): teclear en el editor no cambia ids/orden/colores → la mini-vista no se
  re-renderiza. Solo se pinta la ventana visible (ver "Sidebar flotante").
- **Peek de grupo colapsado:** su estado vive en `GroupPeek`, no en `Sidebar`; las cabeceras reciben
  handlers estables y el hover no re-renderiza la lista (ver "Peek de grupo colapsado").
- **Item de nota (mapa plegado):** el despliegue al hover es estado local de `NoteSectionMap` (su *timing*,
  un solo `pointermove` global en `sectionPeekEngine.ts`), la sección
  abierta solo llega a la fila activa, la medida del tope de 2 filas solo existe en ella
  (`OpenSectionMap`) y el FLIP entre filas no cuesta nada sin cambio de nota activa (ver
  "Sidebar: item de nota").
- **Grupos y carpetas (guías, cursor):** nada de eso re-renderiza la lista. El cursor y la marca de
  plegado los mueve `GroupGuides` (montado una vez, imperativo, con `ResizeObserver`/`MutationObserver` coalescidos a un
  rAF); a `NoteRow` solo le llegan primitivas nuevas (`staggerIndex` capado, y en favoritas
  `groupColor`/`groupName`). Solo los arrastres re-renderizan al cambiar de destino: el de nota
  (`noteMoveTarget`) y el de carpeta para reordenar (`draggingFolder` al empezar/terminar y
  `folderDropTarget` por destino; ver "Sidebar: grupos y carpetas").

## Sidebar flotante (mini-vista + panel superpuesto)
Dos modos del sidebar en la vista normal: **fijado** (en el layout, como siempre) y **flotante**.
Piezas: `lib/miniSidebar.ts` (lógica pura con tests en `tests/lib/miniSidebar.test.ts`),
`Sidebar/SidebarShell.tsx` (alojamiento + hover/foco/drag + medición), `Sidebar/MiniSidebar.tsx`
(dibujo) y `Sidebar/sidebarAnchor.ts` (anclas de contenido).
- **Un solo `Sidebar`, sin remontar.** `SidebarShell` monta siempre la misma instancia en un `aside`
  absoluto dentro de la fila de `App` (`contentRowRef`); el elemento del `Sidebar` (render-prop de
  `App`) va memoizado, así los cambios de hover/foco/medición del shell no re-renderizan la lista. Fijado = un *spacer* en el flujo reserva el
  ancho (transición de `width` 220 ms, igual que antes) y el `aside` va encima a altura completa;
  flotante = el spacer pasa a 0 y el mismo `aside` se convierte en panel (`sidebarWidth` de ancho,
  **toda la altura de la fila** con un inset de 8 px a izquierda/arriba/abajo (`PANEL_INSET`), borde
  redondeado/sombra tipo TOC, `z-index` 40, entrada opacity + translate-x 150 ms). El panel
  es **hermano** de `<main>`, no hijo: así los drops dentro del sidebar no burbujean al handler de
  "soltar en el editor → split" de `main`.
- **Interruptor.** El botón `PanelLeftClose`/`PanelLeftOpen` junto al buscador es un switch
  (`aria-pressed` = fijado, `aria-label` fijo "Pin sidebar", tooltip según estado). `Ctrl+'` alterna
  el modo. Ya no existe la columna de 28 px con `PanelLeftOpen`; para volver a fijar se abre el panel
  y se pulsa el switch. **El cerebro a solas (modo `'brain'`) no cambia:** su sidebar se muestra/oculta
  con `brainSidebarVisible` (y su columna de 24 px), nunca flota; ahí el botón es un "Collapse" normal
  (`hideOnly`: sin `aria-pressed`). **La vista de agentes** (cerebro abierto con las tareas con agentes
  activadas y `brainSettingsStore.viewMode === 'agents'`; en `App` `agentsViewOpen`, lo mismo que el
  `agentsActive` de `BrainView`) se comporta como el editor: flotante por defecto (mini-vista + panel al
  pasar el ratón), y el switch / `Ctrl+'` la fijan o la vuelven a flotante. Su modo es **propio**
  (`brainSettingsStore.agentsSidebarPinned`, `localStorage` `noteflow:agents-sidebar-mode` = `'pinned'`;
  ausente = flotante), no toca `uiState.sidebarMode` del editor. Sin ancla de contenido la franja cubre
  toda la altura; flotando, `<main>` lleva `.sidebar-floating` y `index.css` aparta de la franja la
  cabecera (`.av-hud`) y la consola (`.av-dock`) de la vista, y en estrecho el padding izquierdo de
  `.av-layout`, con `--mini-sidebar-reserve`.
- **Persistencia:** `settings.json → uiState.sidebarMode` (`'pinned' | 'floating'`, local, no
  sincroniza). Arranca fijado hasta que llega `getUiState`; las transiciones del shell están
  desactivadas hasta entonces (`sidebarAnimate`) para que un arranque flotante no reproduzca el plegado.
  `App.tsx` pasa a flotante al entrar en la vista de contenido por cualquier lugar (`ALL_PLACE`, o un
  grupo desde su nombre en el sidebar). El modo se conserva al recorrer sus lugares hasta que se cierra la vista (`contentPlace`
  vuelve a `null`). El interruptor y `Ctrl+'` cambian el modo de la visita y guardan la preferencia.
  Al cerrar la vista se aplica la preferencia guardada.
- **Posición vertical medida (solo la mini-vista).** La franja de la mini-vista ocupa solo la **zona de
  contenido** del pane más a la izquierda: su top/bottom salen del **ancla de contenido** visible más a
  la izquierda (`pickSidebarAnchor` + `floatingSidebarBounds`, inset 12 px como el TOC, altura mínima
  240 px). El **panel no usa esa medición**: abierto cubre toda la fila de contenido (bajo la TitleBar,
  la misma zona que el sidebar fijado), tapando también pestañas/título/toolbar del pane izquierdo.
  Anclas (`data-sidebar-anchor` + callback ref estable `sidebarAnchorRef`): el wrapper del scroller de
  `Editor` (debajo de la toolbar → recoge su alto variable), el textarea raw de `NoteEditor` y el
  cuerpo con scroll de `NoteOverview` y las tres columnas de `ContentView` (debajo de su cabecera).
  Sin ancla (cargando, sin nota, nota cifrada bloqueada) → toda la fila. Se re-mide (rAF) con un
  `ResizeObserver` sobre la fila y sobre el ancla elegida (toolbar que pasa a 2 filas, banners encima,
  hint de overflow del split, animación del spacer…), al montar/desmontar un ancla (el callback ref
  avisa: cambio de vista, raw, nota/sección) y con el scroll horizontal del split (scroll en captura,
  ignorando el de dentro de anclas y del sidebar). **No** hay MutationObserver sobre el editor.
- **Apertura/cierre.** Hover sobre la franja de 24 px (`MINI_STRIP_WIDTH`) del borde izquierdo:
  abre a los 120 ms (más que el TOC, para no saltar al seleccionar texto pegado al borde; con un botón
  pulsado — selección en curso — no abre); click en la franja abre ya. Por encima de la franja (junto a
  pestañas/título/toolbar del pane izquierdo) hay una **zona de borde** estrecha de 8 px
  (`TOP_EDGE_WIDTH`, de `top: 0` hasta el top de la franja) con los mismos handlers, para que acercar el
  ratón arriba a la izquierda también abra sin tapar los controles de la cabecera. Sale del panel/franja → cierra a
  los 200 ms. Sigue abierto mientras: el ratón está encima; hay foco de **texto o teclado** dentro
  (inputs de búsqueda/rename/nuevo grupo-carpeta o `:focus-visible`; el foco que deja un click en un
  botón no cuenta, si no el panel no cerraría tras pulsar una cabecera; Chromium no emite `blur` si el
  input enfocado se desmonta — rename confirmado con Enter —, así que el `MutationObserver` de abajo
  suelta el foco si `document.activeElement` ya no está dentro); hay un `.fixed` dentro
  (menús contextuales, `ConfirmModal`, `EncryptionModal`… — `MutationObserver` sobre el `aside` que
  solo re-comprueba si se inserta/quita un elemento que es o contiene un `.fixed`); o hay un **drag**
  iniciado en él (el `dragend` puede no llegar si el drop re-parenta la fila, así que también cierran
  el drag un `drop` en cualquier sitio y el primer `mousemove` posterior; al terminar, queda abierto
  solo si el punto final está sobre el panel). Escape (salvo en un input de rename, o con un menú
  abierto) cierra y devuelve el foco al editor del pane activo (`focusContentAnchor`) y hace
  `stopPropagation` (si no, el Escape global — listener de `window` en burbuja — de `ContentView`/`NoteOverview` cerraría la vista); la franja no
  reabre hasta que el ratón sale de ella. Seleccionar una nota no lo cierra.
- **Watchdog de hover.** El `hovered` sale de `onMouseEnter/Leave` del `aside`, que React deriva de
  pares `mouseout`/`mouseover`; si se elimina el nodo bajo el puntero (nota pulsada en el peek de grupo,
  portaleado a `<body>`) no hay `mouseout` y el leave no llega nunca. Mientras `floating && hovered`, un
  listener de `mouseover`/`mousemove` en `window` (captura, pasivo) programa el cierre de 200 ms si el
  target no está en el `aside`, la franja ni un `[data-sidebar-portal]`; volver dentro cancela solo el
  temporizador que programó él (no interfiere con el cruce franja↔panel ni con el leave normal).
  Drag/overlay/foco siguen manteniéndolo abierto por su cuenta (`open` es un OR).
- **Abierto/cerrado sin `visibility`.** Cerrado = `opacity: 0` + `pointer-events: none` (sigue
  enfocable). El `pointer-events: none` del `aside` **no basta**: un descendiente con
  `pointer-events: auto` propio (los segmentos clicables de la línea plegada, `.nsm-seg`) seguiría
  recibiendo el hover invisible y su `mouseenter` abriría el panel lejos del borde. Por eso el `aside`
  cerrado lleva `data-sidebar-closed` y `index.css` fuerza `pointer-events: none !important` en él y en
  todos sus descendientes: `Ctrl+Shift+F` (`noteflow:focus-search`) enfoca el buscador aunque esté cerrado y el
  foco lo abre; Tab desde fuera también. Abierto usa `transform: none` (no `translateX(0)`): un
  ancestro transformado sería el *containing block* de los menús/modales `fixed` del sidebar.
- **Scroll solo de la lista.** En ambos modos solo la lista (`notes-list-scroll`) hace scroll; buscador,
  botones de nueva nota/grupo y footer quedan fijos. La única diferencia visual del flotante en `Sidebar`
  (`pinned=false`) es que no lleva `border-r` (el `aside` flotante dibuja su propio borde). Como el
  elemento que scrollea es el mismo, el scroll de la lista se conserva al cambiar de modo.
- **Footer.** Divisor `h-px` de borde a borde y franja `h-10`: a la izquierda la **línea de identidad**
  (`Sidebar/SidebarIdentity.tsx`) y a la derecha un ⋯ (`sidebar.moreOptions`) que abre
  `Sidebar/SidebarFooterMenu.tsx`: un `ContextMenu` `fixed` con
  `placement="above"`. El botón pasa `x = right − 208` (ancho `w-52`, `FOOTER_MENU_WIDTH`) e
  `y = top − 4`, y `ContextMenu` mide su alto y pone `top = y − height`. Así el borde inferior queda 4 px
  sobre el botón, alineado a su derecha; medido en Chromium: menú de 212 px, hueco de 4 px. Es `fixed` y
  no `absolute bottom-full` dentro del pie porque el sidebar puede medir 180 px (`SIDEBAR_MIN`), menos
  que el menú. **`ContextMenu` solo conoce `x`/`y` y su tamaño medido, no los `transform` de su
  `className`**: subirlo con `-translate-y-full` hacía que su *clamp* al viewport (pensado para `y` =
  borde superior) lo recolocara y el translate lo subiera otra vez (unos 180 px de hueco). Para abrir hacia
  arriba, usar `placement="above"`. Arriba del todo, **solo sin plan activo** (`plan == null` de
  `identityStore`, es decir, cuando la línea de identidad no tiene chevron de plan; con o sin sesión), un
  ítem **Sync** (`sidebar.menuSync`, `RefreshCw`) + separador que abre Ajustes → Sync con el mismo evento
  `noteflow:open-github-sync` del menú del plan; con plan no se duplica porque ese menú ya lo ofrece.
  Luego tres bloques (`role="group"` + `aria-label` = su título)
  separados por `h-px`: **Theme** (Light / Dark, ítems radio con check; ver **Light / Dark recuerda el
  último tema de cada tipo** abajo), **Sections** (As map / As row = el ajuste local "Sections in the sidebar") y el toggle "Show
  archived"/"Hide archived". Al abrir, el foco va al primer ítem; al cerrar vuelve al ⋯ si no se ha movido
  a otro sitio (`useMenuFocus`, compartido con el menú del plan). Usa las mismas acciones que Ajustes →
  Apariencia (`themeStore.setTheme` / `setSidebarSectionsStyle`), sin lógica propia; el menú solo se monta
  abierto, así sus suscripciones al `themeStore` no re-renderizan el `Sidebar`.
  El menú se cierra con clic fuera (el listener `click` de `window` del sidebar), Esc o al elegir, y
  cuenta en `peekBlocked`.
- **Light / Dark recuerda el último tema de cada tipo.** "Dark" aplica el último tema oscuro que tuvo el
  usuario y "Light" el último claro (`colorScheme` de `THEMES`), con NoteFlow Dark / NoteFlow Light
  (`DEFAULT_THEME_ID` / `LIGHT_THEME_ID`) por defecto. El check va por el `colorScheme` del tema activo,
  no por su id: con Tokyo Night activo, "Dark" lleva check (y elegirlo no cambia nada). Lógica pura en
  `lib/themeMemory.ts` (tests en `tests/lib/themeMemory.test.ts`): `resolveSchemeTheme` (el recordado si
  existe y es de ese tipo; si no, el por defecto), `themeScheme` (id desconocido = oscuro, como
  `currentTheme`), `rememberTheme` y `sanitizeThemeMemory`. El catálogo es estático (no hay temas de
  usuario), así que un id recordado que ya no está en `THEMES` cae al por defecto. **Un solo sitio
  registra la memoria:** `themeStore.themeMemory` incorpora el tema activo en `initTheme`,
  `reloadUiSettings` (tema llegado por sync o desde otra ventana) y `setTheme` (Ajustes → Apariencia y
  este menú); ningún llamador la toca. **Persistencia:** como el tema se sincroniza, la memoria también:
  `lastDarkThemeId` / `lastLightThemeId` en `ui-settings.json` (saneador de `electron/uiSettings.ts`,
  solo forma, como `theme`). Solo `setTheme` las escribe, y escribe las dos: así también queda guardado
  el tema saliente si solo llegó por un reload (que nunca escribe). Límites conocidos: un cliente que
  solo escribe `theme` (desktop antiguo, móvil) no actualiza la memoria, así que lo que llegue después
  del fichero puede pisar en memoria un tema que solo vio por reload. Además, los **desktops anteriores
  a este cambio y los móviles anteriores a la prueba cerrada 5** (el espejo
  `noteflow-mobile/src/core/uiSettings.ts` las conoce desde `09b9e28`, 2026-11-14) no conocen
  las claves: su saneador reconstruye el fichero solo con las que conoce, así que **las borran en su
  siguiente escritura de `ui-settings.json` de cualquier tipo** (tamaño de fuente, `showToc`…, no solo un
  cambio de tema), y el fichero viaja entero con last-write-wins en GitHub y Cloud. El escritorio cae
  entonces a la memoria en RAM (si la clave falta en el fichero, `reloadUiSettings` conserva la suya) o a
  NoteFlow Dark / Light, sin errores.
- **Línea de identidad del footer** (`SidebarIdentity`, sustituyó al contador "N notes · M sections").
  Una sola línea: círculo de 18 px con una inicial en mayúscula (`bg-text/20 text-text/90`: discreto, sigue
  al color de texto del tema —gris claro con letra casi blanca en oscuro—; mismo para todos) y el texto `text-xs font-mono text-text-muted/40`:
  - **Sin plan** (sin sesión, o con sesión free/caducada/plan aún desconocido): `<usuario> · <almacenamiento>`
    en un único `span truncate`, así que se recorta por el final. Almacenamiento = `Local notes` sin
    sync, `GitHub · <repo>` (solo el nombre, sin owner) con GitHub o `NoteFlow Cloud` si Cloud es el
    backend vivo; sin indicador de estado de sync. Inicial: la del correo con sesión, si no la del usuario.
  - **Con plan** (`activePlan` de `lib/subscriptionPlans.ts`: ambas entitlements → `Bundle`, si no
    `Cloud` o `AI`; desconocidas = sin plan): `<usuario> · <Plan> ⌄`, inicial del correo. Solo el usuario
    se recorta (`min-w-0 truncate`); el ` · ` y el botón del plan son `shrink-0`. El botón (texto
    `text-text-muted/70`, `ChevronDown` 12 px, `aria-haspopup="menu"`) abre `SidebarPlanMenu`
    (en `SidebarFooterMenu.tsx`): `ContextMenu` `w-40` `placement="above"` en `x = left` del botón,
    `y = top − 4`, con **Sync** → `noteflow:open-github-sync` (Ajustes → Sync) y **AI** →
    `noteflow:open-ai-settings` (Ajustes → AI). Mismo foco/a11y que el ⋯. Se cierra con Esc, al elegir o
    con un clic fuera, escuchado en **captura** (`window`, ignora el botón y `[data-plan-menu]`): el ⋯
    hace `stopPropagation`, y así abrir el ⋯ cierra el del plan; a la inversa, el botón del plan no para
    la propagación y el listener del sidebar cierra el ⋯. Informa de su apertura con
    `onMenuOpenChange` → `identityMenuOpen` del `Sidebar`, que cuenta en `peekBlocked`.
  - **Datos:** `<usuario>` = nombre de la carpeta home (`window.noteflow.systemUserName`, valor estático
    leído una vez por el preload con `app:get-user-name`). Cuenta y sync vienen de
    `stores/identityStore.ts`: primitivas planas (`email`, `plan`, `syncBackend`, `githubRepo`) que el componente lee con selectores finos. `connectIdentity()`
    (ref-count; lo llama `SidebarIdentity` al montar) hace `getAccountStatus` + `getActiveSyncStatus` y
    sigue `account:status-changed`, `sync-auth-complete`, `sync:status-changed` y `cloud:status-changed`
    (solo aplica la última petición de cada tipo). `SidebarIdentity` va en `memo` con una sola prop estable:
    los cambios de cuenta/sync no re-renderizan el `Sidebar`.
  - **Truncado medido a 180 px** (Chromium): franja de 180, ⋯ de 23 px pegado a la derecha (`right =
    174`), círculo 18×18 fijo; quedan ~105 px de texto (sin plan, "yagoi · Local notes" ya se recorta) y,
    con "Bundle ⌄" (65 px), ~22 px para el usuario ("ya…").
- **Mini-vista.** Sin texto, una fila por fila real del sidebar, en el mismo orden
  (`buildMiniSidebarRows`, que comparte con `Sidebar` `orderFavorites`/`isSidebarGroupShown`/
  `isSidebarFolderShown` → mismos filtros, archivados y colapsados): nota = rectángulo `text` muy
  tenue con micro-rectángulos de los colores de sus 3 primeras secciones (la activa más marcada; la
  activa es `noteViewId ?? activeNoteId`, como en el sidebar); grupo = pastilla de su color (más corta
  si está colapsado); carpeta = cuadradito contorneado (relleno si colapsada); cabeceras
  (favorites/groups/notes) = línea fina; sus filas hijas llevan un segmento de línea guía del color del
  grupo. Filas de 7 px + 4 px de hueco; si no caben, ventana centrada en la nota activa
  (`miniSidebarWindow`, sin scroll). Franja `opacity-40` en reposo, `90` con hover, 0 con el panel
  abierto; `aria-hidden` (lo accesible es el panel).
- **Reserva a la izquierda.** Con el sidebar flotante `<main>` lleva `.sidebar-floating` y
  `--mini-sidebar-reserve` (`MINI_SIDEBAR_RESERVE` = 34 px); `index.css` lo aplica como
  `--pm-pad-l` del `.ProseMirror` del editor real (`.editor-scroll > .prose-editor`; en Readable + TOC,
  como suelo del mismo `clamp`) y como `padding-left` del textarea raw (`.raw-editor`), así nada de
  texto queda bajo la mini-vista. Las previews `.note-preview` (vista de nota, hover, cerebro; también
  `.prose-editor`) quedan fuera a propósito. Esas previews se pintan fuera del contenedor del editor, así
  que definen ellas mismas `--prose-font-family` con `proseFontStack()` (la vista de nota en `.note-grid`,
  la tarjeta de preview de hover y cerebro en `.section-hover-card`, el panel de la vista de contenido
  en su `.note-preview`) para seguir
  el ajuste de fuente del editor.
  Es el espejo izquierdo de `--toc-reserve`; se aplica a todos los panes (en el split solo el primero
  la necesita, la diferencia es de 10 px).

## Peek de grupo colapsado (`Sidebar/GroupPeek.tsx`, `lib/groupPeek.ts`)
Hover ~400 ms sobre la cabecera de un **grupo colapsado** con ≥1 nota visible → ventanita a la derecha
del sidebar con sus notas (carpetas aplanadas) y un buscador que **toma el foco**. Lógica pura con tests
en `tests/lib/groupPeek.test.ts`: `flattenGroupPeekEntries` (sueltas primero, luego cada carpeta, en el
orden del sidebar; cada entrada lleva su carpeta o `null`), `filterGroupPeekEntries` (=`noteMatchesQuery`
+ `parseSearchQuery`: caché de índice, `#sección` incluido; query vacía → mismo array),
`moveGroupPeekSelection` (↑/↓ con wrap) y `groupPeekPosition` (borde derecho del sidebar + 6 px, top =
cabecera, clamp al viewport: sube si no cabe abajo).
- **Datos:** usa el `item` de grupo que ya deriva `Sidebar` (`useSidebarGroups`), así respeta búsqueda/
  tag/archivados sin recalcular. Las filas son un `PeekRow` memoizado (título 11.5 px + fecha, etiqueta
  `Folder`+nombre de carpeta si viene de una; secciones según el ajuste "Sections in the sidebar", como el
  sidebar y en compacto, ver "Sidebar: item de nota" → `GroupPeek`). Clicks = los
  `rowHandlers` estables del sidebar (`click`/`sectionClick`: Ctrl/Cmd → split; si no, editor en la
  primera sección — o la vista de nota, según "Clicking a note opens" — / en esa sección…); `RowHandlers.click` acepta también `KeyboardEvent` porque Enter lo reutiliza.
  `formatNoteDate`/`renderHighlightedText` viven en `Sidebar/rowText.tsx` (compartidos).
- **Rendimiento:** el estado abierto/cerrado vive en `GroupPeek` (montado una vez en `Sidebar`); las
  cabeceras solo reciben `onPeekHover`/`onPeekLeave` estables (`useCallback([])` → `peekRef`, un
  `useImperativeHandle`). Mover el ratón no re-renderiza el sidebar; cerrado, `GroupPeek` devuelve
  `null` sin calcular nada. El panel interno (`GroupPeekPanel`, `key` = grupo) tiene query/selección
  locales y se mide **una vez** en `useLayoutEffect` (oculto hasta entonces; la altura sin filtrar es la
  máxima, así no salta al teclear). Entrada con el keyframe `group-peek-in` (tailwind, 120 ms).
- **Apertura:** temporizador desde el `mouseenter` (y `mousemove`, que re-arma); no abre si el grupo no
  está colapsado/está vacío, ni con `blocked` (drag de grupo, cualquier
  menú contextual o modal del sidebar, rename/nuevo grupo-carpeta). **Abre también con la ventana sin
  foco** (otra app en primer plano y NoteFlow visible), igual que el sidebar flotante: no hay
  comprobación de `document.hasFocus()`; el `focus()` del buscador ahí solo mueve el foco del DOM, no
  activa la ventana. A cambio, el `blur` de la ventana cancela también el temporizador pendiente (si no,
  un Alt+Tab con el ratón parado sobre una cabecera abriría el peek a espaldas del usuario; mover el
  ratón lo re-arma). Cualquier **tecla** cancela el
  temporizador pendiente: si el usuario escribe en el editor con el ratón parado sobre una cabecera, el
  peek no le roba el foco a mitad de frase (moverlo de nuevo lo re-arma). Tras un click o un cierre con
  el puntero aún en la cabecera, esa cabecera no reabre hasta que el ratón sale (`suppressRef`).
- **Cierre:** salir de cabecera+peek → 250 ms de gracia (cruzar el hueco; volver a la cabecera lo
  cancela; pasar a otra cabecera colapsada cambia de peek). Si el usuario **teclea o usa ↑/↓** en el
  buscador queda **anclado**: solo cierra con click fuera, Esc o navegación. También cierra al abrir
  nota/sección desde cualquier otro sitio (`useNotesStore.subscribe` sobre activeNoteId/
  noteViewId/contentPlace/brain), con Enter en su buscador, scroll dentro del sidebar, blur/resize de la
  ventana o `dragstart`. Si el grupo se expande/vacía o el sidebar pasa a `blocked`, se descarta en render.
- **Click dentro del peek = no cierra** (petición del usuario): abrir una nota o sección con el ratón
  pasa por `navigateFromPeek`, que ejecuta el handler del sidebar con `selfNavRef` a `true` (la
  suscripción al store lo ignora: la navegación es síncrona — `setOpenNoteIds`/`setActiveNote`/
  `openNoteInSplit` — así que el flag basta) y después **desancla** el peek (si se había tecleado, salir ya
  lo cierra) y olvida el foco previo (era de la nota anterior: el cierre por `leave` no lo devuelve). El
  peek sigue abierto bajo el puntero, la nota abierta pasa a ser la activa en su lista y se cierra al
  sacar el ratón como un hover normal. Enter (teclado) sigue abriendo y cerrando.
- **Watchdog de hover propio:** abrir una sección desde el despliegue flotante de una fila lo desmonta
  bajo el puntero (portal a `body`, puede sobresalir del panel); el navegador no emite `mouseout` de un
  nodo eliminado y el `mouseleave` del panel podría no llegar nunca. Mientras está abierto, un
  `mouseover`/`mousemove` en captura fuera del panel, la cabecera bajo el puntero y
  `[data-group-peek-portal]` programa el cierre normal (`leaveUnnoticed`, solo si no hay otro pendiente
  ni está anclado); volver dentro cancela solo el cierre que programó él (mismo patrón que el watchdog de
  `SidebarShell`).
- **Foco:** guarda `document.activeElement` al abrir y lo devuelve al cerrar por ratón-fuera/Esc/
  dismiss (`focus({preventScroll})`; ProseMirror re-aplica su selección al recibir el foco, así que el
  caret se conserva). Click fuera: se devuelve **después** del click y solo si no se llevó el foco a
  otro sitio. Navegar no lo devuelve. Siempre se hace `blur()` del input **antes** de desmontar
  (Chromium no emite `blur` al quitar el elemento enfocado; el sidebar flotante seguiría contando foco
  dentro); el cleanup del panel hace lo mismo como red de seguridad. Esc hace `stopPropagation` (no cierra
  el sidebar flotante ni la overview abierta).
- **Portal + sidebar flotante:** portal a `document.body` con `position: fixed` (el panel flotante puede
  estar transformado → sería containing block). Como los eventos React burbujean por el **árbol React**
  (no el DOM), el hover (`onMouseEnter/Leave` del `aside`) y el foco (`onFocus`/`onBlur`) del peek cuentan
  como "dentro" para `SidebarShell`: el panel flotante no se cierra mientras se usa el peek. El hueco de
  6 px dispara un leave del `aside`, pero el enter del peek cancela su cierre (200 ms). El panel del peek
  lleva `data-sidebar-portal` (`SIDEBAR_PORTAL_ATTR` en `sidebarAnchor.ts`) para el *watchdog* de hover
  del shell (ver "Sidebar flotante"): cuando el peek (o el despliegue de una de sus filas) se desmonta
  bajo el puntero —Enter, Esc, o una sección abierta desde el despliegue—, el navegador no emite
  `mouseout` de un nodo eliminado y React nunca entrega el `mouseleave` del `aside`.

## Sidebar: grupos y carpetas (Índice con guías)
Cabeceras y cuerpos de grupo/carpeta en `Sidebar.tsx` (`renderFolder` y el bloque de grupos),
`NoteGroupHeader.tsx`, `NoteFolderHeader.tsx` (+ `FolderGlyph`) y `GroupGuides.tsx`;
estilos en el bloque `.sbg-*` al final de `index.css`; números y helpers puros en
`src/lib/sidebarGuides.ts` (tests en `tests/lib/sidebarGuides.test.ts`).
- **Color:** `--g` = `colorChannels(group.color)` en el `li` del grupo (`style`); todo el CSS usa
  `rgb(var(--g) / a)`, así vale para variables del tema y para color libre. Solo variables del tema
  (`--text`, `--text-muted`, `--bg-1` = fondo del sidebar, también flotante): claro y oscuro igual.
- **Geometría** (x desde el `li`; el `ul` ya tiene `px-2.5`): pestaña 4–17 (13×10, esquina plegada
  6 px → 9 px plegado) · guía de grupo x=10 (1,5 px, 38 %) · notas sueltas con el título en x=25 (=
  nombre del grupo: `wrapperClassName='pl-[17px]'` + `indent=8` de `renderNoteButton`) · carpeta: icono
  23–37, guía x=30 (26 %), notas en x=43 (`pl-[35px]` + 8). La guía del grupo nace 4 px bajo la pestaña
  (conector `.sbg-gh::before`) y sigue en `.sbg-in::before` por todo el cuerpo, carpetas incluidas.
- **Sticky:** cabecera de grupo `top: 0` (34 px, `.sbg-gh` = el wrapper arrastrable para reordenar
  grupos, hijo directo del `li`, así se pega mientras dure el grupo) y de carpeta `top: 34px`. El sticky
  se corta en un ancestro con `overflow: hidden`, así que el interior del cuerpo (`.sbg-clip`) es
  `overflow: visible` expandido y en reposo, y `hidden` solo plegado o mientras pliega/despliega
  (`[data-anim]`, puesto por `GroupGuides` al ver cambiar `collapsedGroupIds`/`collapsedFolderIds` —
  identidad de los Sets del store— y quitado a los 360+80 ms). Las filas llevan `scroll-margin-top`
  para que la navegación de la búsqueda (`scrollIntoView`) no las deje bajo las cabeceras.
- **Nota activa:** fondo neutro `--text/0.07` (sin tinte del grupo; también favoritas, sin grupo y
  peek). El color lo pone el **cursor**: un `<i class="sbg-cur">` por grupo en `.sbg-in`, que
  `GroupGuides` coloca imperativamente junto a la fila (`top = offsetTop + 7`, alto − 14; x 8,5 en la
  guía del grupo o 28,5 en la de su carpeta). Mide con la **cadena `offsetTop`** (las filas pueden estar
  en FLIP con `transform`). Se desliza (CSS 450 ms) solo cuando cambia la nota abierta; cualquier otro
  recolocado (resize de un cuerpo: carpetas plegando, el mapa de la fila activa que cambia de alto,
  ancho del sidebar; o mutaciones de la lista) es instantáneo, salvo dentro de la ventana de 450 ms
  de un deslizamiento en curso. Oculto si la nota no está en el grupo o su carpeta está plegada; al
  reaparecer salta y hace fade-in. Grupo plegado con la nota abierta (`has-open`): pestaña al 40 % y el
  título de la nota junto al nombre (`.sbg-gact`); carpeta plegada: trazo del icono en el color.
- **Icono personalizado de carpeta** (menú contextual de la carpeta → "Change icon", fila que despliega
  in situ una rejilla de 6 columnas: "Default" + 27 iconos a 16px; elegir aplica y cierra). `NoteFolder.icon` guarda una
  **clave estable** del set curado `FOLDER_ICONS` (`src/lib/folderIcons.ts`; claves = objeto dibujado,
  no el nombre del export de lucide, que cambia entre versiones), nunca un componente. Sin clave o con
  una desconocida (cliente más nuevo) → `FolderGlyph`. Solo se **añaden** claves al final (renombrar o
  quitar una devuelve al predeterminado las carpetas que la usan) + su etiqueta en `common.folderIcons`
  (EN/ES; un test exige etiqueta por clave). `groupsStore.setFolderIcon(id, null)` borra el campo (no
  escribe `icon: null`). Render: `FolderIcon` (donde va el glyph: cabecera y rename del sidebar,
  columna de lugares, ruta de la fila y miga de la vista previa en la vista de contenido; lucide 13 px
  con `.sbg-folder-ico` = mismo gris y mismo acento `has-open` que el glyph, sin solapa animada) y
  `FolderListIcon` (listas con lucide `Folder` de fallback: submenú "Move to folder", barra de
  selección, etiqueta de carpeta del peek). Los inputs de **nueva** carpeta siguen con el glyph.
- **Sin foco al pasar por la cabecera:** el prototipo atenuaba el resto de la lista al dejar el ratón
  sobre la cabecera de un grupo expandido; se quitó a petición del usuario (no le gustaba). La
  atenuación solo existe durante el arrastre de una nota (abajo). El hover de la cabecera solo
  muestra el chevron y alimenta el peek de grupo plegado.
- **Plegar/desplegar** (360 ms, `cubic-bezier(.22,.9,.24,1)`): la guía se recoge (240 ms ease-in) y las
  filas se desvanecen (−3 px); al desplegar la guía se dibuja (480 ms) y las filas entran escalonadas
  30 ms (`--i`: `NoteRow` recibe `staggerIndex` primitivo capado a 10 y monta el estilo dentro; las
  cabeceras de carpeta cuentan tras las sueltas). Las notas de carpeta llevan su índice **en la
  carpeta**; el `.sbg-f` lleva `--fi` (el paso de su cabecera) y el CSS las retrasa a
  `min(--fi + 1 + --i, 10)` al desplegar el grupo (entran tras su cabecera) y a `--i` al desplegar
  solo la carpeta (`.sbg-f[data-anim]`). Así reordenar notas fuera de la carpeta no re-renderiza sus
  filas. El hueco "Drop in…" alinea su texto con los títulos (x 25 / 43, compensando borde y padding).
- **StrictMode (dev):** `GroupGuides` sobrevive al mount→unmount→mount de la misma instancia
  (reinicia `unmounted` y deja los observers a `null` al desmontar); test en
  `tests/components/groupGuides.test.ts` (happy-dom).
- **Arrastre de nota a otro grupo/carpeta:** el destino (`noteMoveTarget`, ahora con el id de la nota
  arrastrada) lleva `is-drop-group` en el `li` (guía 75 %, foco: `.sbg-list.is-drop-spot` atenúa el
  resto) e `is-drop` en el grupo o la carpeta concretos (subrayado `::after` bajo su cabecera, 340 ms
  desde la izquierda). Al final de la lista destino, hueco `.sbg-slot` "Drop in {name}"
  (`sidebar.dropIn`) si la nota no está ya ahí (`dropChangesPlace`; arrastrar desde favoritas a su propio
  grupo no lo muestra). Un destino plegado se abre a los 650 ms con `toggleGroupCollapsed`/
  `toggleFolderCollapsed` (persistido, como un clic). Sustituye al recuadro con tinte anterior. Ojo: el
  id del arrastre se copia como primitivo (`String(ref.current)`) antes de ir al estado; el valor crudo
  de un ref en un `setState` hace que el React Compiler abandone el componente (lint
  `preserve-manual-memoization` sobre `rowHandlers`).
- **Reordenar carpetas (dentro de su grupo):** la cabecera `.sbg-fh` es `draggable` (props
  `onDragStart`/`onDragEnd` de `NoteFolderHeader`; `application/x-noteflow-folder-id`). Estado
  `draggingFolder {id, groupId}` + `folderDropTarget` en `Sidebar` (re-render solo al empezar/terminar o
  cambiar de destino, como el de grupos; también entra en `peekBlocked`). El destino es **todo el bloque**
  `.sbg-f` de una carpeta hermana (cabecera + notas; antes/después por mitades): sus handlers de
  `dragover`/`drop` derivan al reorden si hay carpeta arrastrada y, si no, al "mover nota" de siempre. Los
  handlers de las filas de nota (`li` de `NoteRow`) que caen dentro del bloque **no deben tragarse** el
  evento de una carpeta: sin nota del sidebar arrastrada (`draggingNoteContextRef` a null),
  `handleNoteReorderDragOver` y `handleNoteReorderDrop` salen **antes** de `preventDefault`/
  `stopPropagation` y el evento sube al `.sbg-f` (si no, soltar sobre las notas de una carpeta hermana
  desplegada no haría nada aunque se viera la línea). Los de mover nota salen sin nota arrastrada y los
  de grupo sin grupo arrastrado. La línea de inserción es un `div`
  de alto 0 con `position: relative` al principio o al final del `.sbg-f` (no se le pone `relative` al
  `.sbg-f`: cambiaría el `offsetParent` de las filas que mide `GroupGuides`). Al soltar: `moveIdNextTo`
  (`lib/sidebarGroups.ts`) sobre **todas** las carpetas del grupo por `order` (también las que un filtro
  oculta) → `groupsStore.reorderFolders(groupId, ids)`, que reescribe `order` 0..n de las carpetas del
  grupo y guarda `folders.json` (sincronizado; `noteflow folders` del CLI lista por `order`). Sin IPC nuevo.
- **Peek de grupo plegado:** misma pestaña (esquina 9 px) y nombre 12,5/650 en caja normal en la
  cabecera; la barra de 2 px del borde pasa a ser la guía del grupo a la izquierda de la lista
  (`.sbg-peek-list::before`, fuera del scroller para que no se desplace con él).
- **Favoritas:** estrella en la cabecera y, en cada favorita con grupo, su pestaña pequeña (11×9) antes
  del título (`title` = nombre del grupo).
- **Accesibilidad:** cabeceras `role="button"`, `tabIndex=0`, `aria-expanded`; Enter/Espacio pliegan;
  el chevron (oculto en reposo) aparece con hover o `:focus-visible`. `prefers-reduced-motion`: sin
  transiciones ni escalonado (bloque propio al final del `.sbg-*`).

## Grupos archivados
`NoteGroup.archived?` (en `groups.json`, vía `toggleGroupArchived` en `groupsStore`). Cuando
`showArchived` está off, el sidebar oculta el grupo **y sus notas** (el filtro de `baseNotes`
excluye notas cuyo `group` esté en `archivedGroupIds`, y el render salta el item del grupo); con
`showArchived` on, el grupo aparece atenuado y al final (`useSidebarGroups` ordena archivados
últimos). Las notas conservan su `archived` individual (no se cascada). Reusa el mismo toggle
"Show archived" que las notas. El campo es retrocompatible y lo sincroniza `groups:set`; el CLI lo
ignora. Sin IPC nuevo.
