# Barra lateral: item de nota

## Sidebar: item de nota (mapa plegado + despliegue)
Las secciones de cada fila de nota del sidebar (`NoteRow` en `Sidebar.tsx`) las pinta
`Sidebar/NoteSectionMap.tsx` (estilos `.nsm-*` en `index.css`; lógica pura en `src/lib/sectionLine.ts`
y `sectionSearchMatch` en `searchUtils.ts`, con tests en `tests/lib/sectionLine.test.ts` y
`searchUtils.test.ts`). Habla el mismo lenguaje que el mapa de secciones del editor: cada celda es un
`Sidebar/SectionCell.tsx` (fondo neutro `--text/0.065`, la esquina plegada `.section-map-corner` del
editor en pequeño, la abierta en sólido con la tinta de `resolveSectionInk` vía `useSectionInk`;
`.is-ai-hidden` con la esquina gris y `EyeOff`). Cuatro modos (el `flipKey` de la fila):
- **`line` (nota cerrada):** bajo título+fecha, una línea de 4 px (9 px de margen arriba y 4 px abajo) con un segmento por sección (color de
  la sección al 42 %, ancho ∝ `section.content.length`; `sectionLineWeights`: proporcional, suelo del 3 %
  sin pasar del reparto igual; todo vacío → partes iguales), 2 px entre segmentos y 4 px de mínimo.
  **Sin IPC ni disco**: el contenido ya está en memoria. Con muchas secciones la junta y el mínimo
  encogen con `min()`/`calc()` sobre `--nsm-n` (nº de secciones) para que la línea nunca desborde.
  Hover en la fila → 7 px y color al 90 %; la caja mide 4 px y la línea crece centrada (spine
  `absolute`), así que el hover no mueve la lista. Las ocultas a la IA, más tenues (20 % / 45 %).
  **Click en un segmento = abre su sección** (como una celda del peek: `onPeekCellClick`, que también
  quita el peek si estaba abierto; Ctrl/Cmd+click la abre en un panel aparte; click derecho = menú de
  la sección). El spine sigue con `pointer-events: none` y solo los `.nsm-line .nsm-seg` lo reactivan,
  con un `::before` que amplía la zona de click al margen de la fila y a media junta por lado (entre
  segmentos el click cae en la fila y abre la nota). El segmento bajo el puntero se ilumina y el resto
  se atenúa al 28 % (`:has(.nsm-seg:hover)`, salvo si el peek ya ilumina uno con `.has-lit`). La copia
  de la línea en la vista de contenido (`.cv-line`, sin `.nsm-line`) sigue decorativa.
  Accesible como `role="img"` con `aria-label` "Sections: a, b, c" (`sidebar.sectionsSummary`).
- **Despliegue (peek) a la derecha de la lista** (variante "B · Mapa", 2026-11-18): el puntero quieto
  **300 ms** en **cualquier parte de la fila** de una nota cerrada hace flotar el mismo mapa con nombres
  **a la derecha de la barra** (no encima de la línea: antes tapaba la nota de debajo). Solo en modo
  `line` con **2+ secciones** (con una, la línea ya lo dice todo); nunca en la nota abierta (ya muestra su
  mapa), en táctil ni con botones pulsados. Con búsqueda activa no sale en las filas que la búsqueda
  despliega (modo `search`, el mapa ya está en línea); una nota que coincide solo por título/etiquetas
  sigue en modo `line` y sí lo tiene.
  - **Motor (`Sidebar/sectionPeekEngine.ts`, módulo singleton):** elegir qué fila abre necesita ver todas
    a la vez (cambio rápido, triángulo), así que el *timing* no vive en cada fila: cada `NoteSectionMap`
    elegible registra un *target* (`registerSectionPeek`: su `li[data-note-row]` + `open`/`close`/`panel`/
    `beside`) y **un solo `pointermove`** global (capture, passive; instalado mientras haya targets) lo
    decide con `closest('[data-note-row]')`. Reglas: sobre el peek abierto → nada se cierra; sobre su
    fila → actualiza el ápice del triángulo; **paso rápido**: con un peek abierto (o cerrado hace
    < 450 ms) otra fila elegible lo cambia a los **50 ms**; **triángulo de paso (menu-aim)**: con el peek
    abierto, mientras el puntero esté dentro del triángulo (último punto en la fila abierta → esquinas
    superior e inferior del borde izquierdo del peek, ±8 px) las filas que cruza no lo roban: solo
    cambia (o cierra, si no está en fila elegible) si se queda quieto **280 ms**; fuera de fila y peek
    cierra con gracia **160 ms** (cruzar el hueco), **60 ms** si está en otra fila no elegible, 120 ms al
    salir de la ventana. Geometría pura (posición, ancho, triángulo) en `src/lib/sectionPeek.ts`, con
    tests en `tests/lib/sectionPeek.test.ts`.
  - **Posición:** portal a `document.body`, `fixed` (`z-index` 45, bajo los menús contextuales; con
    `data-sidebar-portal` para el watchdog del sidebar flotante), no `absolute` en la fila: los cuerpos de
    grupo/carpeta llevan `overflow:hidden` y el panel flotante puede estar transformado. Se coloca a
    **6 px del borde derecho de la superficie** de la lista —el ancestro con `data-sidebar-surface`
    (`SIDEBAR_SURFACE_ATTR` en `sidebarAnchor.ts`): el `aside` de `SidebarShell` (acoplado o flotante;
    su caja ya es la visible, con borde) o el panel del peek de grupo—, arriba al nivel de la fila
    (−2 px) y subido hasta el margen de 8 px si no cabe abajo. Ancho **312 px** (`.is-side`, padding 5,
    celdas de 24 px; en compacto siguen las de 19), recortado a lo que quede de ventana. **Sin sitio**
    (< 200 px libres a la derecha, **o menos sitio que el ancho que tendría encima de la línea** —línea
    + 8 px, tope 312—, p. ej. barra a 480 px en ventana de 700: al lado quedarían ~206 px y las celdas
    bajarían a dos filas): cae al diseño anterior, **encima de la línea** (ancho de la línea, sube si no cabe), que entonces sí la oculta (`.is-covered`)
    y su preview vuelve a ir bajo el cursor; el triángulo no aplica ahí. Colocación y franja horizontal se deciden **una sola vez, al abrir**
    (`sectionPeekSideSpan`; estado `peek` + refs, sin desajuste posible entre clase, atributo de preview y
    posición); el *layout effect* solo calcula el `top` con el alto medido (`sectionPeekSideTop`).
  - **Animación:** las celdas nacen de los segmentos de la línea (FLIP 420 ms; 380 en el *fallback*) y el
    panel entra con fade + `translateX(-4px → 0)` 150 ms (etiquetas con `nsm-label-in` 150 ms después);
    sale con fade + `translateX(-3px)` 130 ms. Nada con `prefers-reduced-motion`.
  - **Fila mientras está abierto:** la línea **sigue visible** y la fila conserva su aspecto de hover
    (`[data-peeking]` en el `li`: fondo como su `hover:bg-surface-3` y línea gruesa al 90 %; con el puntero
    sobre el portal la fila ya no está en `:hover`). Al pasar por una celda del peek se **resalta su
    segmento** y se atenúan los demás (`.nsm-spine.has-lit` + `.nsm-seg.is-lit`, 28 %); entre celdas se
    mantiene la última, al salir del peek se limpia. Todas las marcas van por DOM (sin re-render), se
    quitan en cuanto empieza el cierre y vuelven si se reabre durante el fade.
  - **Cierres:** al instante con blur/resize de la ventana, `dragstart` o un **clic derecho**
    (`contextmenu` en captura: si no, la apertura armada por el puntero quieto sobre la fila saltaba
    ~0,3 s después junto al menú contextual; además el temporizador no abre si `hasOpenOverlay()` ve un
    menú o diálogo encima), y con un **scroll que mueva la
    fila pendiente o la abierta** (escucha en captura; actúa solo si `e.target` es el documento o un
    elemento que contiene `pendTarget.row`/`openTarget.row` —`scrollMovesRows` en `lib/sectionPeek.ts`,
    testeado—, el mismo criterio que `GroupPeek`; el resto de scrolls, p. ej. el chat de IA haciendo
    `scrollTo` en cada fragmento o el editor, no le afectan). Estas escuchas viven con el registro (de la
    primera fila elegible a la última, como el `pointermove`) y también **cancelan una apertura
    pendiente**: un scroll con rueda mueve la lista bajo un puntero quieto (sin `pointermove`) y si no la
    fila armada abriría ya desplazada. Con cualquier tecla que no sea un modificador (Ctrl/Cmd sigue
    sirviendo para abrir al lado), que además cancela una apertura pendiente; clic en una celda (abre la
    nota en esa sección).
    No es alcanzable con teclado (celdas del peek `tabIndex=-1`): con teclado se abre la nota y su mapa sí
    es navegable.
- **`open` (nota activa = `noteViewId ?? activeNoteId`, como el resaltado de la fila):** bloque
  reticulado `flex-wrap` (celdas 22 px, juntas 3 px, radio 6 fuera / 3 dentro; etiqueta capada a
  120 px con el truco del *sizer* del editor). La sección abierta va en sólido y crece
  (`flex-grow: 2.6`); al cambiarla, transición CSS como en el editor.
  La resuelve `Sidebar` para la fila activa (`resolveOpenSectionId`:
  sección del panel que muestra la nota → la recordada → la primera; si ningún panel la muestra —p. ej.
  su note overview abierta sin que la nota esté en ningún panel; si un panel la tiene, manda la sección
  de ese panel—, solo la recordada o ninguna) desde dos selectores primitivos del store, y solo esa
  fila recibe `openSectionId` (las demás `null`): teclear no re-renderiza filas. Celdas focusables
  (`role="button"`, Enter/Espacio; Espacio con `preventDefault` para no hacer scroll).
  **Tope de 2 filas** (`OpenSectionMap`, subcomponente que **solo se monta en la fila activa y sin
  coincidencias de búsqueda**; también en el mapa compacto del peek de grupo): mismo algoritmo que el tope de 3 filas del
  editor (`planSectionMap` con `maxRows: 2` y sin `addWidth` + `visibleSectionIndices` de
  `src/lib/sectionMap.ts`), medido sobre una capa oculta `.nsm-measure` con todas las celdas a su ancho
  natural (`SectionCell measure`: copia inerte **sin `data-flip`**, foco, preview ni handlers, para que el
  FLIP no la vea) y la píldora `+N` con N = total; `useLayoutEffect` (firma id+nombre+`aiHidden`, sección
  abierta, idioma) + `ResizeObserver` (ancho del mapa y la capa). Lo que no cabe se pliega en la celda
  **`+N`** (`.nsm-cell.nsm-pill`: neutra, a su ancho natural, sin esquina; `sidebar.moreSections`
  `'+{count}'`, corto por el ancho del sidebar, con tooltip/aria-label plural `sidebar.showAllSections`);
  la abierta queda siempre visible (fijada). Pulsarla despliega todas y aparece una celda con `ChevronUp`
  (`sidebar.showLessSections`) para replegar. Las píldoras son `span role="button"` (están dentro del
  `<button>` de la fila): clic y Enter/Espacio con `stopPropagation`, no abren ni cambian la nota; con
  teclado el foco pasa a la píldora que aparece. `expanded` es estado local: al dejar de estar activa la
  nota (o al empezar a coincidir con una búsqueda) el subcomponente se desmonta y vuelve plegado. Desplegar/plegar anima
  las celdas que siguen (FLIP 300 ms sobre el mapa), las que aparecen entran con fade y las filas de
  debajo se deslizan (`captureRowTops`/`playRowShift` de `NoteSectionFlip.tsx`, los mismos de
  `RowShiftFlip`, sobre la lista con scroll más cercana: sidebar o peek de grupo); nada con
  reduced-motion. **Sin tope** cuando la búsqueda o el `#filtro` coinciden con alguna de sus secciones
  (`match`: una sección que coincide no puede quedar tras `+N`; se pinta el mapa completo, sin medir ni
  píldoras), ni en `search` ni en el despliegue flotante, que es un vistazo completo.
- **`search` (búsqueda o `#filtro` activos):** las notas cuyas secciones coinciden muestran el mapa **en
  línea** (no flotante), sin apuntar a la línea: `#filtro` muestra **solo** las secciones cuyo nombre
  coincide (como en la fila con scroll); con texto, todas, con las coincidentes (nombre o cuerpo) teñidas de
  su color al 20 % y el resto atenuadas (45 %). El término (filtro o texto) se resalta con
  `renderHighlightedText`. Si la nota solo coincide por título/tags, conserva su línea. La nota activa
  muestra siempre todas sus secciones (con el marcado de coincidencias encima).
- **Sin secciones** (p. ej. nota cifrada y bloqueada: `sections: []`) → no se pinta nada (igual en
  `SectionTabsRow`). Desbloqueada, sus secciones están en memoria y se ve como cualquier otra.
- **Clics:** fila → `handlers.click` (editor en la **primera sección**, vía el mismo `openAtSection` que
  `sectionClick`; sin secciones → solo `setActiveNote`; con "Clicking a note opens" = `Note overview` y
  más de una sección → vista de nota, ver "Vista de nota"); celda (mapa abierto,
  búsqueda o peek) → `handlers.sectionClick` (Ctrl/Cmd → panel al lado; resto igual que antes); clic
  derecho en celda → menú de sección. Preview de sección al hover en todas las celdas salvo la abierta
  (ya está en el editor): bajo el cursor (`'cursor-below'`) en la fila, y en las celdas del peek
  **a la derecha del peek**, alineado con la celda (placement `'panel-right'` de `SectionPreview`: el
  ancla es el ancestro `data-preview-panel` en horizontal y la celda en vertical, medido al abrir; sin ese
  ancestro equivale a `'element-right'`), para no tapar el propio peek. Si el peek se cierra con el
  puntero encima (tecla, scroll…), la celda no recibe `mouseleave`: `closePeek` llama a
  `dismissNote(noteId)` del provider para que su preview no se quede colgado. Los **segmentos no llevan
  preview** (el peek vive en sus celdas). Arrastrar/reordenar la nota no cambia (la fila sigue siendo el
  `<button draggable>`; el peek está fuera de él).
- **FLIP entre filas (`Sidebar/NoteSectionFlip.tsx` + `src/lib/flip.ts`):** al cambiar de nota activa,
  la fila nueva se despliega y la anterior se pliega **en el mismo commit**. `FlipScope` (componente de
  clase) usa `getSnapshotBeforeUpdate` —corre tras el render y **antes de tocar el DOM**, para todo el
  árbol a la vez— para medir los `[data-flip]` (clave = id de sección, en segmentos y celdas) relativos a
  la caja `.nsm` (`display: flow-root`, así su origen no cambia entre modos), y tras el commit los anima
  de la caja vieja a la nueva (translate+scale, 460 ms, `cubic-bezier(.22,.9,.24,1)`). La animación
  **no** se lanza en el propio `componentDidUpdate` sino en un `queueMicrotask` (`afterSyncRenders`;
  igual en `RowShiftFlip`): el tope de 2 filas del mapa abierto calcula su primer plan en un
  `useLayoutEffect` y pliega en un **segundo commit síncrono** (React lo vacía al final del primero,
  antes de pintar); medir el "Last" antes vería el mapa sin plegar y las celdas aterrizarían mal. Las
  secciones plegadas no tienen celda: no se animan (aparecen/desaparecen), el resto sí. Clic en una
  celda del peek **a la derecha de la lista** (`.is-side`): el peek se desmonta en ese mismo commit y el
  mapa se despliega **desde la línea** (etiquetas tarde), como al abrir la nota sin peek —sus celdas están
  ~300 px a la derecha, fuera de las cajas que recortan el mapa abierto (scroll de la lista, `aside`
  flotante, panel del peek de grupo), y entrarían cortadas por el borde de la barra—. Solo el peek de
  reserva **encima de la línea** cede **sus** celdas: el mapa flotante "se convierte" en el de la nota
  sin cortes. Uno en fade-out se ignora.
  Desde la línea, las etiquetas entran 200 ms después. **Solo** anima transiciones desde/hacia `open`:
  una búsqueda cambia muchas filas a la vez entre `line` y `search` y medirlas por tecla no compensa
  (cambio instantáneo). `RowShiftFlip` (`PureComponent` montado una vez en `Sidebar`), cuando cambia la
  nota activa, recorre en el mismo snapshot **todas** las filas `[data-note-row]` leyendo su
  `getBoundingClientRect` (barato: el layout está limpio antes de mutar; no se corta al pasar el borde
  inferior porque las filas de un grupo colapsado siguen maquetadas dentro de su caja de alto 0 y no
  respetan el orden visual), se queda con las de alto > 0 que caen en el rect del sidebar (máx. 200) y
  desliza con `translateY` las que se movieron. Sin cambio de nota activa ambos salen en la comparación de props:
  coste cero al teclear. `prefers-reduced-motion`: sin FLIP, fades ni transiciones.
- **Rendimiento:** `NoteRow` sigue memoizada con `handlers` estables; el estado del peek es **local** de
  `NoteSectionMap` (un `setState` al abrir y otro al cerrar, nunca por `pointermove`); los temporizadores
  viven en el motor (módulo, no React) y las animaciones van por refs / Web Animations, así que el hover
  no re-renderiza la lista. La medida
  del tope de filas (capa oculta, `ResizeObserver`, `useLayoutEffect`) vive en `OpenSectionMap`, que
  solo existe en la fila activa: las cerradas nunca miden.
- **Ajuste "Sections in the sidebar"** (Ajustes → Apariencia y menú ⋯ del footer; `themeStore.sidebarSectionsStyle`:
  `'map'` por defecto | `'row'`; **local**, en `localStorage` `noteflow-sidebar-sections`, como la
  escala de UI): `'row'` pinta las secciones con `SectionTabsRow` (ver abajo), siempre visibles, sin
  línea ni despliegue. `Sidebar` lee el ajuste una vez y lo pasa a `NoteRow` como prop primitiva
  (cambiarlo re-renderiza las filas una vez; nada más). El peek de grupo colapsado lo sigue igual (ver
  `GroupPeek` abajo); la vista de contenido no depende del ajuste (siempre el mapa completo).
- **`SectionTabsRow` (fila con scroll de celdas):** una sola línea sin salto con scroll horizontal
  (scrollbar nativa oculta con `.section-tabs-scroll`, máscara en los bordes, flechas al desbordar) de
  celdas `SectionCell` a su ancho natural (`.nsm-scroll`, `flex: 0 0 auto`, etiqueta capada a 160 px; la
  abierta en sólido con `useSectionInk`). Es su **único diseño** (los antiguos chips de color y su
  atenuación `dimmed` se eliminaron) y lo usan dos sitios con el ajuste `'row'`: la fila del sidebar y la del
  **peek de grupo colapsado** (la variante `'card'` de las tarjetas de las antiguas vistas de grupo /
  all-content se eliminó con ellas). La prop `placement` (`'sidebar'` | `'peek'`) fija el sangrado lateral
  para que la fila llegue de borde a borde (`-mx-2.5`/`px-2.5` en la fila, `-mx-2`/`px-2` en el peek) y
  `'peek'` añade `.nsm-compact`: celdas de 19 px, letra 10 px, esquina 5 px (7 px al
  hover), `EyeOff` 8 px y etiqueta capada a 130 px.
  La celda abierta (`activeSectionId`) se mantiene a la vista: al montar (al instante) y al cambiar la
  sección abierta (suave, salvo reduced-motion) se ajusta solo el `scrollLeft` de la fila (no
  `scrollIntoView`, que movería también la lista en vertical), con 22 px de margen para librar el borde
  difuminado y las flechas. El `#filtro` (`sectionFilter`) filtra las celdas y se resalta el término
  (el filtro o, si no hay, el texto de `searchQuery`). Preview de sección al hover, clic y clic derecho
  los da `SectionCell` (el peek suprime el menú contextual).
- **Sección abierta marcada:** la fila del sidebar y el peek resuelven la de la nota resaltada con
  `resolveOpenSectionId` sobre los dos selectores primitivos de `Sidebar/useOpenNoteSection.ts`
  (compartidos; el peek solo se suscribe mientras está abierto) y solo la fila activa recibe el id. La
  vista de contenido marca su propia selección (la sección de la vista previa), no la del editor.
- **`GroupPeek`** (peek de grupo colapsado) sigue el mismo ajuste que el sidebar (selector primitivo en
  `GroupPeekPanel`, que solo existe mientras está abierto), siempre en compacto (`.nsm-compact`):
  - `'row'`: `SectionTabsRow placement="peek"`.
  - `'map'` (por defecto): `NoteSectionMap inGroupPeek`, con los mismos modos que en el sidebar (línea
    en las cerradas con su despliegue —el mismo motor y reglas—, mapa abierto en la activa, `search` con la query del
    peek; el mapa abierto, también con el tope de 2 filas y `+N`). En compacto la línea lleva 7/3 px de
    margen, el mapa abierto 5 px arriba y sus celdas 19 px con etiqueta capada a 100 px (las de 22 px pesaban demasiado bajo títulos de 11.5 px). El `<li>` de
    `PeekRow` lleva `data-note-row` (lo que `NoteSectionMap` toma como su fila: disparador del
    despliegue, hover que engorda la línea y `[data-peeking]`, con su regla para `button[data-peek-index]`; no
    lleva `data-note-id`, que `Sidebar` busca en el documento). Celdas → `onOpenSection` del peek
    (modificadores incluidos; pasa por `navigateFromPeek`, así que **no** cierra el peek, ver "Click dentro
    del peek" arriba) vía un `mapHandlers` memoizado; sin menú contextual.
  - **Despliegue junto al peek:** el panel del peek lleva `data-sidebar-surface`, así que el mapa flotante
    se abre **a la derecha del peek** (no del sidebar). Va en portal a `document.body` con
    `.is-over-group-peek` (`z-index` 51, sobre el `z-50` del peek) y `data-group-peek-portal`
    (`GROUP_PEEK_PORTAL_ATTR` en `sidebarAnchor.ts`): el `pointerdown` global del peek no lo trata como
    "fuera", así que el clic en una celda llega. Pasar del peek al despliegue no lo cierra: el portal es
    hijo React del panel y los `onMouseEnter/Leave` de React siguen el árbol React (el hueco de 6 px
    dispara el leave del peek, pero el enter del despliegue cancela su cierre de 250 ms; salir del
    despliegue hacia fuera sí cuenta como salir del peek); con `data-sidebar-portal`, el watchdog del
    sidebar flotante también lo cuenta como dentro. Lo mismo vale para el despliegue de una fila del
    sidebar flotante respecto a su `aside` (cierre de 200 ms). El despliegue se cierra con cualquier scroll (también el de
    la lista del peek), con tecla y al salir de fila+despliegue; al cerrarse el peek se desmonta con él.
    Sin FLIP al abrir el peek (`FlipScope` solo anima cambios de modo hacia/desde `open`, nunca al montar;
    `RowShiftFlip` solo mide filas dentro del sidebar).
  - Alto de la lista por modo (`LIST_MAX_HEIGHT`, ≈ cinco notas): `map` 200 px (≈39 px por nota cerrada;
    la activa ≈49), `row` 240 px (≈48 px por nota). `ESTIMATED_HEIGHT`: 260 / 300.
  - Sin atenuación de las notas no activas (los chips usaban `dimmed`): las celdas ya son neutras (fondo
    `--text/0.065`, texto apagado), como en el sidebar, donde tampoco se atenúan; `.is-dim` queda
    reservado al "no coincide" de la búsqueda.
