# Barra lateral: item de nota

- [Modos del mapa de la fila](#modos-del-mapa-de-la-fila)
- [Línea plegada](#línea-plegada)
- [Despliegue a la derecha de la lista](#despliegue-a-la-derecha-de-la-lista)
- [Mapa abierto y tope de 2 filas](#mapa-abierto-y-tope-de-2-filas)
- [Búsqueda](#búsqueda)
- [Clics y preview de sección](#clics-y-preview-de-sección)
- [FLIP entre filas](#flip-entre-filas)
- [Rendimiento](#rendimiento)
- [Ajuste "Sections in the sidebar" y fila con scroll](#ajuste-sections-in-the-sidebar-y-fila-con-scroll)
- [En el peek de grupo](#en-el-peek-de-grupo)

Las secciones de cada fila de nota (`NoteRow` en `Sidebar.tsx`) las pinta `Sidebar/NoteSectionMap.tsx`;
lógica pura en `src/lib/sectionLine.ts` y `sectionSearchMatch` en `searchUtils.ts` (testeadas). Habla el
mismo lenguaje que el mapa de secciones del editor: cada celda es un `Sidebar/SectionCell.tsx` con la esquina
plegada del editor y la abierta en sólido con la tinta de `resolveSectionInk` (`useSectionInk`).

## Modos del mapa de la fila

El modo es el `flipKey` de la fila:

- **`line`:** nota cerrada → línea de segmentos (§ "Línea plegada").
- **`open`:** nota activa (`noteViewId ?? activeNoteId`, como el resaltado de la fila) → mapa reticulado.
- **`search`:** búsqueda o `#filtro` activos y alguna sección coincide → mapa en línea.
- **Sin secciones** (nota cifrada bloqueada: `sections: []`) → no se pinta nada (igual en `SectionTabsRow`).

## Línea plegada

Una línea con un segmento por sección, ancho ∝ `section.content.length` (`sectionLineWeights`: suelo del 3 %
sin pasar del reparto igual; todo vacío → partes iguales). **Sin IPC ni disco**: el contenido ya está en
memoria. Con muchas secciones la junta y el mínimo encogen con `calc()` sobre `--nsm-n`, para que la línea
nunca desborde. En hover la línea crece centrada sobre una caja de alto fijo, así el hover no mueve la lista.

- **Clic en un segmento = abre su sección** (Ctrl/Cmd → panel aparte; clic derecho = menú de sección). El
  spine es `pointer-events: none` y solo los segmentos lo reactivan; entre segmentos el clic cae en la fila y
  abre la nota. Por eso el `aside` flotante cerrado fuerza `pointer-events: none !important` en todo su árbol
  (`.agents/context/views/sidebar.md` § "Apertura y cierre").
- La copia de la línea en la vista de contenido (`.cv-line`) es decorativa.
- Accesible como `role="img"` con `aria-label` "Sections: a, b, c".

## Despliegue a la derecha de la lista

El puntero quieto **300 ms** en cualquier parte de la fila de una nota cerrada hace flotar el mapa con nombres
**a la derecha de la barra**. Solo en modo `line` con **2+ secciones** (con una, la línea ya lo dice todo);
nunca en la nota abierta, en táctil ni con botones pulsados. No es alcanzable con teclado (celdas
`tabIndex=-1`): con teclado se abre la nota y su mapa sí es navegable.

Decisión: `.agents/decisions/views-section-peek-side.md`

### Motor

`Sidebar/sectionPeekEngine.ts` es un **módulo singleton**: elegir qué fila abre necesita ver todas a la vez,
así que el *timing* no vive en cada fila. Cada `NoteSectionMap` elegible registra un *target*
(`registerSectionPeek`) y **un solo `pointermove`** global (captura, pasivo; instalado mientras haya targets)
lo decide con `closest('[data-note-row]')`. Reglas:

- sobre el peek abierto no se cierra nada;
- **paso rápido:** con un peek abierto (o cerrado hace < 450 ms) otra fila elegible lo cambia a los 50 ms;
- **triángulo de paso (menu-aim):** mientras el puntero esté dentro del triángulo entre el último punto en la
  fila abierta y el borde izquierdo del peek, las filas que cruza no lo roban; solo cambia si se queda quieto
  280 ms;
- fuera de fila y peek cierra con gracia de 160 ms (cruzar el hueco).

Geometría pura (posición, ancho, triángulo, `scrollMovesRows`) en `src/lib/sectionPeek.ts`, testeada.

### Posición

Portal a `document.body`, `fixed` (bajo los menús contextuales; con `data-sidebar-portal` para el watchdog del
sidebar flotante), no `absolute` en la fila: los cuerpos de grupo/carpeta llevan `overflow: hidden` y el panel
flotante puede estar transformado. Se coloca junto al borde derecho de la **superficie** de la lista (ancestro
con `data-sidebar-surface`: el `aside` de `SidebarShell` o el panel del peek de grupo). **Sin sitio** a la
derecha (poco espacio libre, o menos que el ancho que tendría encima de la línea) cae al diseño de reserva:
**encima de la línea**, tapándola, con la preview bajo el cursor y sin triángulo. Colocación y franja
horizontal se deciden **una sola vez, al abrir** (`sectionPeekSideSpan`), para que clase, atributo de preview
y posición no se desajusten; después solo se recalcula el `top` con el alto medido.

### Fila mientras está abierto

La línea sigue visible y la fila conserva su aspecto de hover (`[data-peeking]`, porque con el puntero sobre
el portal la fila ya no está en `:hover`). Al pasar por una celda del peek se resalta su segmento. Todas las
marcas van por DOM (sin re-render) y se quitan en cuanto empieza el cierre.

### Cierres

- Al instante con blur/resize de la ventana, `dragstart` o un **clic derecho** (`contextmenu` en captura: si
  no, la apertura armada saltaba junto al menú contextual; además el temporizador no abre si
  `hasOpenOverlay()` ve un menú o diálogo).
- Con un **scroll que mueva la fila pendiente o la abierta** (`scrollMovesRows`, mismo criterio que
  `GroupPeek`); el resto de scrolls (el chat de IA haciendo `scrollTo` por fragmento, el editor) no le
  afectan. También **cancela una apertura pendiente**: la rueda mueve la lista bajo un puntero quieto sin
  `pointermove` y la fila armada abriría ya desplazada.
- Con cualquier tecla que no sea un modificador (Ctrl/Cmd sigue sirviendo para abrir al lado), que también
  cancela una apertura pendiente; y con clic en una celda.

## Mapa abierto y tope de 2 filas

Bloque reticulado con la sección abierta en sólido y más ancha. La resuelve `Sidebar` para la fila activa
(`resolveOpenSectionId` sobre los selectores primitivos de `Sidebar/useOpenNoteSection.ts`: sección del panel
que muestra la nota → la recordada → la primera; si ningún panel la muestra, solo la recordada o ninguna), y
**solo esa fila recibe `openSectionId`** (las demás `null`): teclear no re-renderiza filas. Celdas focusables
(Enter/Espacio; Espacio con `preventDefault` para no hacer scroll).

**Tope de 2 filas** (`OpenSectionMap`, que **solo se monta en la fila activa y sin coincidencias de
búsqueda**): mismo algoritmo que el tope de 3 filas del editor (`planSectionMap` + `visibleSectionIndices` de
`src/lib/sectionMap.ts`), medido sobre una capa oculta con todas las celdas a su ancho natural. Esa capa usa
copias inertes **sin `data-flip`** para que el FLIP no las vea. Lo que no cabe se pliega en una píldora `+N`;
la abierta queda siempre visible. Las píldoras son `span role="button"` porque están dentro del `<button>` de
la fila: clic y Enter/Espacio con `stopPropagation`. `expanded` es estado local: al dejar de ser activa la nota
vuelve plegado. **Sin tope** cuando la búsqueda o el `#filtro` coinciden con alguna sección (una sección que
coincide no puede quedar tras `+N`), ni en `search` ni en el despliegue flotante.

## Búsqueda

Las notas cuyas secciones coinciden muestran el mapa **en línea** (no flotante): con `#filtro`, **solo** las
secciones cuyo nombre coincide; con texto, todas, con las coincidentes (nombre o cuerpo) teñidas y el resto
atenuadas; el término se resalta con `renderHighlightedText`. Una nota que coincide solo por título o etiquetas
conserva su línea (y su despliegue). La nota activa muestra siempre todas sus secciones.

## Clics y preview de sección

- Fila → `handlers.click`: editor en la **primera sección** (vía `openAtSection`); sin secciones, solo
  `setActiveNote`; con "Clicking a note opens" = Note overview y más de una sección, la vista de nota
  (`.agents/context/views/note-overview.md` § "Entradas").
- Celda (mapa abierto, búsqueda o peek) → `handlers.sectionClick` (Ctrl/Cmd → panel al lado); clic derecho →
  menú de sección.
- Preview al hover en todas las celdas salvo la abierta (ya está en el editor): bajo el cursor en la fila, y
  en el peek **a la derecha del peek** (placement `'panel-right'`) para no taparlo. Si el peek se cierra con el
  puntero encima, la celda no recibe `mouseleave`: `closePeek` llama a `dismissNote(noteId)` del provider para
  que la preview no se quede colgada. Los segmentos no llevan preview.
- Arrastrar la nota no cambia: la fila sigue siendo el `<button draggable>` y el peek está fuera de él.

## FLIP entre filas

`Sidebar/NoteSectionFlip.tsx` + `src/lib/flip.ts`. Al cambiar de nota activa, la fila nueva se despliega y la
anterior se pliega **en el mismo commit**.

- `FlipScope` (componente de clase) usa `getSnapshotBeforeUpdate` —corre tras el render y antes de tocar el
  DOM, para todo el árbol a la vez— para medir los `[data-flip]` (clave = id de sección) relativos a la caja
  `.nsm` (`display: flow-root`, así su origen no cambia entre modos).
- **Trampa:** la animación no se lanza en `componentDidUpdate` sino en un `queueMicrotask`
  (`afterSyncRenders`; igual en `RowShiftFlip`): el tope de 2 filas calcula su primer plan en un
  `useLayoutEffect` y pliega en un **segundo commit síncrono**; medir el "Last" antes vería el mapa sin plegar.
- Clic en una celda del peek a la derecha: el mapa se despliega **desde la línea**, no desde las celdas del
  peek, que están fuera de las cajas que recortan el mapa abierto y entrarían cortadas. Solo el peek de reserva
  encima de la línea cede sus celdas.
- **Solo** anima transiciones desde/hacia `open`: una búsqueda cambia muchas filas a la vez y medirlas por
  tecla no compensa.
- `RowShiftFlip` (montado una vez) desliza las filas que se movieron, leyendo en el mismo snapshot todas las
  `[data-note-row]` visibles (máx. 200). No se corta al pasar el borde inferior porque las filas de un grupo
  plegado siguen maquetadas en su caja de alto 0 y no respetan el orden visual.
- Sin cambio de nota activa ambos salen en la comparación de props: coste cero al teclear.
  `prefers-reduced-motion`: sin FLIP.

## Rendimiento

- `NoteRow` sigue memoizada con `handlers` estables.
- Por ser `memo`, una fila no se entera sola de que cambió el día: toda etiqueta que dependa del día
  («HH:mm» hoy, «Ayer»: `formatNoteDate`) lee el día de `useCurrentDay` (un intervalo por ventana, más foco y
  `visibilitychange` para volver de suspensión) y lo pasa a `formatNoteDate`. Lo usan también el peek de
  grupo y la vista de contenido.
- El estado del despliegue es **local** de `NoteSectionMap` (un `setState` al abrir y otro al cerrar, nunca por
  `pointermove`); los temporizadores viven en el motor (módulo, no React) y las animaciones van por refs / Web
  Animations: el hover no re-renderiza la lista.
- La medida del tope de filas (capa oculta, `ResizeObserver`, `useLayoutEffect`) vive en `OpenSectionMap`, que
  solo existe en la fila activa: las cerradas nunca miden.

## Ajuste "Sections in the sidebar" y fila con scroll

`themeStore.sidebarSectionsStyle`: `'map'` por defecto | `'row'`; **local** (`localStorage`
`noteflow-sidebar-sections`), en Ajustes → Apariencia y en el menú ⋯ del footer. `Sidebar` lo lee una vez y lo
pasa a `NoteRow` como prop primitiva. La vista de contenido no depende del ajuste.

`'row'` usa `SectionTabsRow`: una sola línea con scroll horizontal de celdas a su ancho natural, siempre
visibles, sin línea ni despliegue; la usan la fila del sidebar y el peek de grupo (`placement`). La celda
abierta se mantiene a la vista ajustando solo el `scrollLeft` de la fila, no con `scrollIntoView`, que movería
también la lista en vertical. El `#filtro` filtra las celdas.

## En el peek de grupo

`GroupPeek` sigue el mismo ajuste (selector en `GroupPeekPanel`, que solo existe abierto), siempre en compacto:
`'row'` → `SectionTabsRow placement="peek"`; `'map'` → `NoteSectionMap inGroupPeek` con los mismos modos,
motor y tope de 2 filas.

- El `<li>` de `PeekRow` lleva `data-note-row` (lo que `NoteSectionMap` toma como su fila) pero **no**
  `data-note-id`, que `Sidebar` busca en el documento.
- Las celdas abren por `navigateFromPeek`, así que **no** cierran el peek
  (`.agents/context/views/sidebar.md` § "Peek de grupo colapsado"); sin menú contextual.
- **Despliegue junto al peek:** el panel del peek lleva `data-sidebar-surface`, así que el mapa flotante se
  abre a su derecha, en portal por encima del peek y con `data-group-peek-portal`: el `pointerdown` global del
  peek no lo trata como "fuera" y el clic en una celda llega. Pasar del peek al despliegue no lo cierra porque
  el portal es hijo React del panel y `onMouseEnter/Leave` siguen el árbol React. Lo mismo vale para el
  despliegue de una fila respecto al `aside` del sidebar flotante. Se cierra con cualquier scroll (también el de
  la lista del peek).
- Sin FLIP al abrir el peek: `FlipScope` nunca anima al montar.
- Las notas no activas no se atenúan (las celdas ya son neutras); `.is-dim` queda reservado al "no coincide" de
  la búsqueda.
