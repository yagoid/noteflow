# Barra lateral: rendimiento, modo flotante, grupos y carpetas

- [Carga de notas en batch](#carga-de-notas-en-batch)
- [Rendimiento del sidebar y la búsqueda (escala = miles de notas)](#rendimiento-del-sidebar-y-la-búsqueda-escala--miles-de-notas)
- [Sidebar flotante](#sidebar-flotante)
- [Footer: menú, tema e identidad](#footer-menú-tema-e-identidad)
- [Peek de grupo colapsado](#peek-de-grupo-colapsado)
- [Grupos y carpetas (Índice con guías)](#grupos-y-carpetas-índice-con-guías)
- [Grupos archivados](#grupos-archivados)

El item de nota (mapa de secciones plegado y su despliegue) está en
`.agents/context/views/sidebar-note-item.md`.

## Carga de notas en batch

`loadNotes()` usa `fs:read-all-notes` (un solo IPC, con reintentos si el FS no está listo en Windows al
despertar o arrancar). Crítico para el tiempo de arranque con muchas notas.

## Rendimiento del sidebar y la búsqueda (escala = miles de notas)

Invariantes fáciles de romper sin querer:

- **Búsqueda cacheada** (`src/lib/searchUtils.ts`): `getNoteSearchIndex(note)` normaliza título, etiquetas,
  nombres y cuerpos de sección **una vez por versión de nota**, en un `WeakMap` keyed por el **objeto `Note`**.
  Como `updateNote` siempre crea un objeto nuevo, la entrada se invalida sola. Toda búsqueda sobre el cuerpo
  (`Sidebar`, `notesStore.getFilteredNotes`, `CommandPalette`, peek de grupo) debe ir por
  `getNoteSearchIndex`/`noteMatchesQuery`; **nunca** re-normalizar el contenido entero por tecla (es
  O(texto total) por carácter).
- **Filas memoizadas** (`Sidebar.tsx`): cada nota es un `NoteRow` (`React.memo`) que solo recibe **props
  primitivas o estables** y un objeto `handlers` de **identidad fija** (`useMemo([])`) que delega en un
  `rowApiRef` refrescado en `useLayoutEffect`. Así, al teclear en el editor solo se re-renderiza la fila de la
  nota editada. No pasar a `NoteRow` callbacks recreados por render.
- **Sin virtualización:** todas las filas se montan en el DOM; el árbol anidado con grupos/carpetas plegables
  y drag & drop lo hace no trivial. Es el siguiente paso si la lista se vuelve lenta.
- **Mini-vista del sidebar flotante:** sus filas se derivan en `Sidebar` solo mientras flota y `SidebarShell`
  las guarda solo si cambia su firma (`miniRowsSignature`): teclear no cambia ids, orden ni colores.
- **Peek de grupo** y **despliegue del item de nota**: su estado vive en su componente, no en `Sidebar`; el
  hover no re-renderiza la lista (§ "Peek de grupo colapsado" y `.agents/context/views/sidebar-note-item.md`
  § "Rendimiento").
- **Guías y cursor de grupos:** los mueve `GroupGuides` de forma imperativa (montado una vez, observers
  coalescidos a un rAF). Solo los arrastres re-renderizan al cambiar de destino (`noteMoveTarget`,
  `draggingFolder`/`folderDropTarget`).

## Sidebar flotante

Dos modos en la vista normal: **fijado** (en el layout) y **flotante** (mini-vista en el borde izquierdo +
panel superpuesto al pasar el ratón). Piezas: `lib/miniSidebar.ts` (lógica pura, testeada),
`Sidebar/SidebarShell.tsx` (alojamiento, hover/foco/drag, medición), `Sidebar/MiniSidebar.tsx` y
`Sidebar/sidebarAnchor.ts` (anclas de contenido).

### Un solo Sidebar, sin remontar

`SidebarShell` monta siempre la misma instancia en un `aside` absoluto; fijado, un *spacer* en el flujo
reserva el ancho; flotante, el spacer pasa a 0 y el mismo `aside` se convierte en panel a toda la altura de la
fila de contenido. Como el elemento que hace scroll es el mismo, el scroll de la lista se conserva al cambiar
de modo. El elemento del `Sidebar` va memoizado: hover, foco y medición del shell no re-renderizan la lista.
El panel es **hermano** de `<main>`, no hijo: así un drop dentro del sidebar no burbujea al "soltar en el
editor → split" de `main`.

### Modos y persistencia

- El botón junto al buscador es un switch (`aria-pressed` = fijado); `Ctrl+'` alterna. Para volver a fijar se
  abre el panel y se pulsa el switch.
- `settings.json → uiState.sidebarMode` (`'pinned' | 'floating'`, local). Arranca fijado hasta que llega
  `getUiState`, con las transiciones desactivadas (`sidebarAnimate`) para que un arranque flotante no
  reproduzca el plegado.
- Al entrar en la vista de contenido (por cualquier lugar) pasa a flotante; el modo se conserva al recorrer
  sus lugares y al cerrarla se aplica la preferencia guardada. El switch y `Ctrl+'` cambian el modo de la
  visita y guardan la preferencia.
- **El cerebro a solas** no flota: su sidebar se muestra/oculta con `brainSidebarVisible` y el botón es un
  "Collapse" normal (`hideOnly`).
- **La vista de agentes** se comporta como el editor (flotante por defecto) con su **modo propio**
  (`brainSettingsStore.agentsSidebarPinned`, `localStorage` `noteflow:agents-sidebar-mode`), sin tocar
  `uiState.sidebarMode`. Flotando, `<main>` lleva `.sidebar-floating` e `index.css` aparta de la franja su
  cabecera y su consola con `--mini-sidebar-reserve`.

### Posición vertical medida (solo la mini-vista)

La franja de la mini-vista ocupa solo la **zona de contenido** del pane más a la izquierda: top/bottom salen
del **ancla de contenido** visible más a la izquierda (`pickSidebarAnchor` + `floatingSidebarBounds`). El panel
no usa esa medición: abierto cubre toda la fila de contenido. Anclas (`data-sidebar-anchor` + el callback ref
estable `sidebarAnchorRef`): el scroller de `Editor`, el textarea raw de `NoteEditor`, el cuerpo de
`NoteOverview` y `.cv-body` de `ContentView`. Sin ancla (cargando, sin nota, nota cifrada bloqueada) → toda la
fila. Se re-mide con un `ResizeObserver` sobre la fila y el ancla, al montar/desmontar un ancla y con el scroll
horizontal del split. **No** hay MutationObserver sobre el editor (coste por tecla).

### Apertura y cierre

- Hover sobre la franja izquierda: abre a los 120 ms (más que el TOC, para no saltar al seleccionar texto
  pegado al borde; con un botón pulsado no abre); clic en la franja abre ya. Una zona de borde estrecha por
  encima de la franja abre igual sin tapar los controles de la cabecera del pane. Salir cierra a los 200 ms.
- Sigue abierto mientras: el ratón está encima; hay foco de **texto o teclado** dentro (el foco que deja un
  clic en un botón no cuenta, si no el panel no cerraría tras pulsar una cabecera); hay un `.fixed` dentro
  (menús, modales; un `MutationObserver` sobre el `aside` que solo mira inserciones de `.fixed`); o hay un
  **drag** iniciado en él.
- **Trampa de Chromium:** no emite `blur` si el input enfocado se desmonta (rename confirmado con Enter); el
  `MutationObserver` suelta el foco si `document.activeElement` ya no está dentro.
- **Trampa del drag:** el `dragend` puede no llegar si el drop re-parenta la fila; también cierran el drag un
  `drop` en cualquier sitio y el primer `mousemove` posterior. Lo mismo vale para el fin del arrastre de una
  nota (refs, indicadores y el overlay de vista en paralelo de `App`): soltarla en un grupo o carpeta
  desmonta su botón, así que `Sidebar` lo cierra también desde `window` (`dragend` y `drop` en captura, el
  `drop` diferido para que los handlers de suelta lean antes las refs), como `ContentView`.
- Escape (salvo en un input de rename o con un menú abierto) cierra, devuelve el foco al editor del pane
  activo (`focusContentAnchor`) y hace `stopPropagation`: si no, el Escape global de
  `ContentView`/`NoteOverview` (listener de `window` en burbuja) cerraría la vista. La franja no reabre hasta
  que el ratón sale de ella. Seleccionar una nota no cierra el panel.
- **Watchdog de hover:** `hovered` sale de `onMouseEnter/Leave`, que React deriva de pares
  `mouseout`/`mouseover`; si se elimina el nodo bajo el puntero (p. ej. una nota pulsada en el peek de grupo,
  portaleado a `<body>`) el leave no llega nunca. Mientras flota con hover, un listener de
  `mouseover`/`mousemove` en `window` (captura) programa el cierre si el target no está en el `aside`, la
  franja ni un `[data-sidebar-portal]`; volver dentro cancela solo el temporizador que programó él.
- **Cerrado sin `visibility`:** cerrado = `opacity: 0` + `pointer-events: none`, y sigue enfocable
  (`Ctrl+Shift+F` enfoca el buscador y el foco lo abre; Tab también). El `pointer-events: none` del `aside`
  **no basta**: un descendiente con `pointer-events: auto` propio (los segmentos clicables de la línea plegada)
  seguiría recibiendo el hover invisible y abriría el panel lejos del borde; por eso el `aside` cerrado lleva
  `data-sidebar-closed` y `index.css` fuerza `pointer-events: none !important` en todo su árbol. Abierto usa
  `transform: none` (no `translateX(0)`): un ancestro transformado sería el *containing block* de los menús y
  modales `fixed` del sidebar.

### Mini-vista y reserva

- Sin texto, una fila por fila real del sidebar en el mismo orden (`buildMiniSidebarRows`, que comparte con
  `Sidebar` `orderFavorites`/`isSidebarGroupShown`/`isSidebarFolderShown`: mismos filtros, archivados y
  plegados). Si no caben, ventana centrada en la nota activa (`miniSidebarWindow`, sin scroll). `aria-hidden`:
  lo accesible es el panel.
- Con el sidebar flotante `<main>` lleva `.sidebar-floating` y `--mini-sidebar-reserve`; `index.css` lo aplica
  como padding izquierdo del editor y del textarea raw para que ningún texto quede bajo la mini-vista. Es el
  espejo izquierdo de `--toc-reserve`. Las previews `.note-preview` quedan fuera a propósito; como se pintan
  fuera del contenedor del editor, definen ellas mismas `--prose-font-family` con `proseFontStack()`.

## Footer: menú, tema e identidad

### Menú ⋯

`Sidebar/SidebarFooterMenu.tsx`: un `ContextMenu` `fixed` con `placement="above"`. Es `fixed` y no
`absolute bottom-full` porque el sidebar puede medir menos (`SIDEBAR_MIN`) que el menú. **`ContextMenu` solo
conoce `x`/`y` y su tamaño medido, no los `transform` de su `className`**: subirlo con `-translate-y-full`
hacía que su *clamp* al viewport lo recolocara y el translate lo subiera otra vez. Para abrir hacia arriba, usar
`placement="above"`.

Contenido: un ítem **Sync** (abre Ajustes → Sync) solo **sin plan activo** (con plan ya lo ofrece el menú del
plan), y los bloques Theme (Light / Dark), Sections (As map / As row, el ajuste local "Sections in the
sidebar") y "Show/Hide archived". Usa las mismas acciones que Ajustes → Apariencia, sin lógica propia; solo se
monta abierto, así sus suscripciones al `themeStore` no re-renderizan el `Sidebar`. Abierto cuenta en
`peekBlocked`.

### Light / Dark recuerda el último tema de cada tipo

"Dark" aplica el último tema oscuro del usuario y "Light" el último claro, con NoteFlow Dark / Light por
defecto. El check va por el `colorScheme` del tema activo, no por su id. Lógica pura en `lib/themeMemory.ts`
(testeada); un id recordado que ya no está en `THEMES` cae al por defecto.

- **Un solo sitio registra la memoria:** `themeStore.themeMemory` incorpora el tema activo en `initTheme`,
  `reloadUiSettings` y `setTheme`; ningún llamador la toca.
- **Persistencia:** como el tema se sincroniza, la memoria también: `lastDarkThemeId` / `lastLightThemeId` en
  `ui-settings.json` (saneador de `electron/uiSettings.ts`). Solo `setTheme` las escribe, y escribe las dos,
  para que quede también el tema que solo llegó por un reload.
- **Trampa entre clientes:** un cliente que no conoce las claves (desktops anteriores a la función y móviles
  anteriores al espejo en `noteflow-mobile/src/core/uiSettings.ts`) reconstruye el fichero solo con las que
  conoce y **las borra en su siguiente escritura de `ui-settings.json` de cualquier tipo**; el fichero viaja
  entero con last-write-wins en GitHub y Cloud. El escritorio cae entonces a la memoria en RAM (si falta la
  clave, `reloadUiSettings` conserva la suya) o al tema por defecto, sin errores. Un cliente que solo escribe
  `theme` tampoco actualiza la memoria.

### Línea de identidad

`Sidebar/SidebarIdentity.tsx`: inicial + `<usuario> · <almacenamiento>` (Local notes / `GitHub · <repo>` /
NoteFlow Cloud, sin estado de sync) sin plan, o `<usuario> · <Plan> ⌄` con plan (`activePlan` de
`lib/subscriptionPlans.ts`; entitlements desconocidas = sin plan). Con plan solo se recorta el usuario.

- `<usuario>` = nombre de la carpeta home (`window.noteflow.systemUserName`, leído una vez por el preload).
- Cuenta y sync vienen de `stores/identityStore.ts`: primitivas planas leídas con selectores finos.
  `connectIdentity()` (con ref-count) hace las peticiones iniciales y sigue los eventos de cuenta y sync,
  aplicando solo la última petición de cada tipo. `SidebarIdentity` va en `memo` con una sola prop estable:
  los cambios de cuenta/sync no re-renderizan el `Sidebar`.
- El menú del plan (`SidebarPlanMenu`: Sync, AI) se cierra con clic fuera escuchado en **captura**; el ⋯ hace
  `stopPropagation`, así abrir el ⋯ cierra el del plan, y el botón del plan no para la propagación, así el
  listener del sidebar cierra el ⋯. Su apertura cuenta en `peekBlocked`.

## Peek de grupo colapsado

Hover ~400 ms sobre la cabecera de un **grupo plegado** con ≥1 nota visible → ventanita a la derecha del
sidebar con sus notas (carpetas aplanadas) y un buscador que **toma el foco**. `Sidebar/GroupPeek.tsx` +
lógica pura en `lib/groupPeek.ts` (testeada: aplanado en el orden del sidebar, filtro con
`noteMatchesQuery`, selección con wrap, posición). Usa el `item` de grupo que ya deriva `Sidebar`, así respeta
búsqueda, etiqueta y archivados sin recalcular; los clics son los `rowHandlers` estables del sidebar.

- **Rendimiento:** el estado vive en `GroupPeek` (montado una vez); las cabeceras solo reciben
  `onPeekHover`/`onPeekLeave` estables. Cerrado devuelve `null` sin calcular. El panel se mide **una vez** (la
  altura sin filtrar es la máxima, así no salta al teclear).
- **Apertura:** no abre si el grupo no está plegado o está vacío, ni con `blocked` (drag de grupo, menú o
  modal del sidebar, rename). Abre también con la ventana sin foco (como el sidebar flotante); a cambio, el
  `blur` de la ventana cancela el temporizador pendiente (si no, un Alt+Tab con el ratón parado sobre una
  cabecera lo abriría a espaldas del usuario). **Cualquier tecla** cancela el temporizador: el peek no roba el
  foco a mitad de frase. Tras un clic o cierre con el puntero en la cabecera, no reabre hasta que el ratón sale
  (`suppressRef`).
- **Cierre:** salir de cabecera + peek → 250 ms de gracia. Si el usuario teclea o usa ↑/↓ en el buscador queda
  **anclado** (solo cierra con clic fuera, Esc o navegación). También cierra al navegar desde otro sitio
  (suscripción al store), con Enter, scroll dentro del sidebar, blur/resize de la ventana o `dragstart`.
- **Clic dentro del peek no lo cierra** (preferencia del usuario): `navigateFromPeek` ejecuta el handler con
  `selfNavRef` a `true` (la navegación es síncrona, así que el flag basta para que la suscripción la ignore),
  desancla el peek y olvida el foco previo. Enter sigue abriendo y cerrando.
- **Watchdog de hover propio:** abrir una sección desde el despliegue de una fila lo desmonta bajo el puntero y
  el `mouseleave` del panel podría no llegar; mismo patrón que el del sidebar flotante (§ "Apertura y
  cierre").
- **Foco:** guarda `document.activeElement` al abrir y lo devuelve al cerrar por ratón fuera/Esc
  (`preventScroll`; ProseMirror re-aplica su selección, así el caret se conserva). Con clic fuera se devuelve
  después del clic y solo si no se llevó el foco a otro sitio. Siempre `blur()` del input **antes** de
  desmontar: Chromium no emite `blur` al quitar el elemento enfocado y el sidebar flotante seguiría contando
  foco dentro. Esc hace `stopPropagation`.
- **Portal y sidebar flotante:** portal a `document.body` con `position: fixed` (el panel flotante puede estar
  transformado). Como los eventos React burbujean por el **árbol React**, hover y foco del peek cuentan como
  "dentro" para `SidebarShell`. El panel lleva `data-sidebar-portal` para el watchdog del shell.

## Grupos y carpetas (Índice con guías)

Cabeceras y cuerpos en `Sidebar.tsx`, `NoteGroupHeader.tsx`, `NoteFolderHeader.tsx` y `GroupGuides.tsx`;
estilos `.sbg-*` en `index.css`; helpers puros en `src/lib/sidebarGuides.ts` (testeados).

- **Color:** `--g` = canales del color del grupo; el resto usa solo variables del tema, así vale igual en claro
  y oscuro y para color libre.
- **Cabeceras sticky:** la de grupo es el wrapper arrastrable hijo directo del `li` (así se pega mientras dure
  el grupo) y la de carpeta va debajo. **Trampa:** el sticky se corta en un ancestro con `overflow: hidden`,
  así que el cuerpo es `overflow: visible` en reposo y `hidden` solo plegado o mientras anima (`[data-anim]`).
  Las filas llevan `scroll-margin-top` para que `scrollIntoView` de la búsqueda no las deje bajo las cabeceras.
- **Cursor de la nota activa:** el color lo pone un cursor por grupo que `GroupGuides` coloca imperativamente
  midiendo con la **cadena `offsetTop`** (las filas pueden estar en FLIP con `transform`). Se desliza solo
  cuando cambia la nota abierta; cualquier otro recolocado es instantáneo.
- **Icono personalizado de carpeta:** `NoteFolder.icon` guarda una **clave estable** del set curado
  `FOLDER_ICONS` (`src/lib/folderIcons.ts`; claves = objeto dibujado, no el nombre del export de lucide, que
  cambia entre versiones), nunca un componente. Sin clave o con una desconocida (cliente más nuevo) → glyph por
  defecto. **Solo se añaden claves al final** (renombrar o quitar una devuelve al predeterminado las carpetas
  que la usan), con su etiqueta en `common.folderIcons` (un test exige etiqueta por clave).
  `groupsStore.setFolderIcon(id, null)` borra el campo (no escribe `icon: null`).
- **Sin atenuación al pasar por la cabecera:** se probó atenuar el resto de la lista y se quitó porque no
  gustaba al usuario; solo se atenúa durante el arrastre de una nota.
- **Plegar/desplegar** con filas escalonadas: `NoteRow` recibe `staggerIndex` primitivo capado; las notas de
  carpeta llevan su índice **en la carpeta**, así reordenar notas fuera de la carpeta no re-renderiza sus filas.
- **StrictMode:** `GroupGuides` sobrevive al mount→unmount→mount de la misma instancia (test en
  `tests/components/groupGuides.test.ts`).
- **Arrastre de nota a otro grupo o carpeta:** un destino plegado se abre a los 650 ms con
  `toggleGroupCollapsed`/`toggleFolderCollapsed` (persistido, como un clic); el hueco "Drop in {name}" solo
  sale si la nota no está ya ahí (`dropChangesPlace`). **Trampa:** el id del arrastre se copia como primitivo
  (`String(ref.current)`) antes de ir al estado; el valor crudo de un ref en un `setState` hace que el React
  Compiler abandone el componente.
- **Reordenar carpetas dentro de su grupo:** la cabecera de carpeta es `draggable`; el destino es **todo el
  bloque** de una carpeta hermana (antes/después por mitades). **Trampa:** los handlers de las filas de nota
  del bloque **no deben tragarse** el evento de una carpeta: sin nota arrastrada salen antes de
  `preventDefault`/`stopPropagation` y el evento sube al bloque. No se pone `position: relative` al bloque (la
  línea de inserción es un `div` relativo propio): cambiaría el `offsetParent` de las filas que mide
  `GroupGuides`. Al soltar, `moveIdNextTo` sobre **todas** las carpetas del grupo por `order` (también las
  ocultas por un filtro) → `groupsStore.reorderFolders` reescribe `order` 0..n en `folders.json`
  (sincronizado; el CLI lista por `order`).
- **Accesibilidad:** cabeceras `role="button"`, `aria-expanded`, Enter/Espacio pliegan; con
  `prefers-reduced-motion`, sin transiciones ni escalonado.

## Grupos archivados

`NoteGroup.archived?` en `groups.json` (`toggleGroupArchived`). Con "Show archived" apagado el sidebar oculta
el grupo **y sus notas** (`baseNotes` excluye las notas de `archivedGroupIds`); encendido, el grupo aparece
atenuado y al final. Las notas conservan su `archived` individual (no se propaga). El campo es
retrocompatible, lo sincroniza `groups:set` y el CLI lo ignora.
