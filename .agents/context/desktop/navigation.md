# Paneles, historial de navegación y cambios externos

- [Vista dividida por paneles (`lib/paneUtils.ts` + `notesStore`)](#vista-dividida-por-paneles-libpaneutilsts--notesstore)
- [Historial de navegación (Atrás / Adelante) (`lib/navHistory.ts` + `stores/navHistoryStore.ts`)](#historial-de-navegación-atrás--adelante-libnavhistoryts--storesnavhistorystorets)
- [Sync entre ventanas](#sync-entre-ventanas)
- [fs.watch de cambios externos](#fswatch-de-cambios-externos)

## Vista dividida por paneles (`lib/paneUtils.ts` + `notesStore`)
El área del editor muestra uno o más **paneles** `{paneId, noteId, sectionId?}` (`openPanes` +
`activePaneId`; `activeNoteId` = nota del panel activo y se deriva en cada cambio de layout con
`layoutState()` — mucho código sigue leyendo `activeNoteId`). La misma nota puede estar en varios
paneles, cada uno en su sección. La lógica de layout es pura y testeada (`tests/lib/paneUtils.test.ts`).
- **Indexado por `paneId`**, no por nota: `key`, `data-pane-id`, anchos (`paneWidths`), reordenado
  (`reorderPane`) y el panel activo (anillo + `isPaneActive` de `NoteEditor`, que decide quién atiende
  `Ctrl+T/W/M/F/S/Tab`).
- **`sectionId` del panel = sección que muestra AHORA** (`NoteEditor` llama a `setPaneSection` al
  cambiar de sección, junto a `rememberActiveSection`). Al montar, el editor elige: request pendiente
  → `pendingInitialSectionId` → sección del panel → recordada por nota → primera.
- **Abrir:** `openNoteInSplit(noteId, sectionId?)`. Con sección (Ctrl+click en tag de sección, "Open
  section alongside") → panel NUEVO aunque la nota ya esté abierta; si existe uno exactamente en esa
  nota+sección, lo enfoca. Sin sección (Ctrl+click en nota, "Open alongside", soltar una nota en el
  editor) → si la nota ya está en un panel lo enfoca (abrir la nota entera dos veces solo duplicaría
  la vista). Cierra las vistas a pantalla completa para que el panel se vea.
- **`setActiveNote(id)`** enfoca el panel de esa nota si existe (el split se mantiene) o colapsa a un
  único panel **reutilizando el `paneId` activo** (el editor no se remonta al cambiar de nota, como el
  editor único de antes). `setOpenNoteIds(ids)` (legacy, lo usan overviews/cerebro con `[id]`) reutiliza
  paneles por nota. Hacer clic en un panel inactivo llama a `focusPane(paneId)`.
- **`noteflow:request-section`** acepta `paneId` opcional en el detail. Sin él lo atiende UN solo
  panel: el activo de esa nota, si no el primero de esa nota, y si la nota no está abierta el activo
  (el que `setActiveNote` va a reutilizar). Antes lo atendían todos los editores montados.
- **Borrado de nota / sección:** `removeNotesFromLayout` quita los paneles de la nota y conserva los
  demás (antes un borrado metía una nota "fallback" en el split). Si otro panel/ventana borra la sección
  activa de un panel, `NoteEditor` cae explícitamente a la primera sección y resetea el buffer raw —
  si no, el siguiente tecleo escribiría el texto de la sección borrada en la de fallback.
- `loadNotes` en una recarga completa (pull de sync, otra ventana) **conserva** los paneles abiertos
  y solo poda los de notas desaparecidas (antes colapsaba el split en cada recarga). La restauración
  al arrancar (`uiState.activeNoteId/activeSectionId`) crea el panel inicial con esa sección.
- Guardado sin pisarse entre paneles: ver "Sync entre ventanas" (cola por nota + `updateSection`).
- **Poda de notas vacías y guardados pendientes (`lib/pendingEdits.ts`):** al salir de una nota
  (`setActiveNote` desde la sidebar, `focusPane` al clicar otro panel) `maybePruneOnLeave` borra la
  nota si sigue con título por defecto y secciones vacías (solo ventana principal). Los editores
  guardan con debounce (rich 400 ms, raw 600 ms, título 300 ms) y mientras tanto el store aún tiene
  el texto viejo: tecleando en una nota nueva y clicando otro panel, la nota parecía vacía, se
  borraba y el guardado tardío no encontraba nota (texto perdido). Ahora cada debounce es un
  `createDebouncedSave()` que se registra mientras está pendiente, con la nota/sección **capturadas al
  programarlo** (no al disparar: el panel puede mostrar ya otra nota; reprogramar para otro destino
  ejecuta el pendiente en vez de descartarlo). Invariante: `maybePruneOnLeave` hace
  `flushPendingEdits(noteId)` **antes** de mirar la nota (encola las escrituras) y `pruneEmptyNote`
  corre **en la cola de la nota** (`noteWriteQueue`), detrás de esas escrituras, re-comprueba
  `isPrunable` con el store ya actualizado y no borra si hay un guardado pendiente. `Editor` y
  `NoteEditor` además hacen flush al desmontarse. Cierre de ventanas: los botones de cerrar de la
  ventana de sección y del sticky llaman a `closeWindowAfterSaving()` (flush + espera a que la cola
  se vacíe, máx. 2 s, luego `window.noteflow.close()`; main destruye la ventana con `win.close()`);
  `App` hace además `flushPendingEdits()` en `beforeunload` para el resto de cierres (Alt+F4, salir
  de la app): best effort, el IPC sale tras el handler salvo que haya otra escritura de esa nota en
  vuelo o la nota esté cifrada (la escritura espera a `encryptSections` y puede no salir). Si la nota
  vuelve a ser la activa mientras el prune espera en la cola, no se borra. Tests en `tests/lib/pendingEdits.test.ts`.
- **Sync de contenido externo en los editores (`lib/externalContentSync.ts`):** cuando el store trae
  otro `content` para la sección abierta (otro panel/ventana, pull de GitHub, NoteFlow Cloud realtime,
  CLI), antes se **saltaba** si el editor tenía el foco (para no pisar lo tecleado tras un guardado
  aún en cola) y el efecto no volvía a correr: la siguiente pulsación guardaba el texto viejo encima
  del remoto, sin aviso (bug B1). Ahora cada editor distingue **ecos de sus propios guardados** de
  actualizaciones genuinas:
  - **Outbox:** cada guardado que entrega al store (`recordSave`) se apunta. Comparación **exacta**,
    espacios incluidos (`sameContent`): los ficheros de sección se escriben tal cual, así que indentar la
    primera línea o añadir/quitar una línea en blanco inicial es un cambio que hay que guardar; solo se
    normaliza lo que normaliza una relectura del disco (BOM, CRLF → LF), para que un eco que vuelve vía
    `loadNotes` siga casando. **"No hay nada que guardar"** = igual a lo **último entregado** (`lastHandedOff` /
    `needsSave`: la última entrada del outbox, o el store si no hay nada en vuelo), **no** al store: con
    "ab" aún en cola, Backspace vuelve al "a" del store y ese "a" hay que escribirlo (si no, aterriza "ab"
    y el editor muestra "a"). Lo decide el propio editor (`saveContent` de `Editor.tsx`, `scheduleRawSave`
    del raw y del sticky); por eso `handleSectionContentChange` (NoteEditor) y `handleContentChange`
    (sticky) ya **no** comparan con el store. Lo que no cambia nada no se apunta (no habrá eco, y una
    entrada rancia se tragaría luego una actualización que volviera a él). `OUTBOX_LIMIT` = 200, muy por
    encima de lo alcanzable con guardados con debounce: una entrada desalojada cuyo eco sí llegara se
    tomaría por externa y se fusionaría duplicando texto. Cubre la carrera que motivó
    el salto: edición A → se guarda md_A (cola async; lenta en notas cifradas, PBKDF2) → edición B →
    llega `content = md_A` → es **eco**, se ignora (antes un `setContent(md_A)` perdía B).
  - **Decisión** (`decideExternalContent` / `resolveExternalContent`, tests en
    `tests/lib/externalContentSync.test.ts`): **echo** si coincide con una entrada del outbox (la más
    antigua; se descartan ella y las anteriores) → no se toca nada; **same** si el editor ya lo muestra
    (en rich, también si el doc parseado `eq` el actual: otra serialización del mismo doc no mueve el
    caret); **apply** si no hay edición local en vuelo → se aplica **aunque tenga el foco**; **merge**
    si hay debounce pendiente (`DebouncedSave.isPending()`) **o** un guardado propio aún sin eco
    (outbox no vacío: aplicar tal cual lo quitaría del editor y luego aterrizaría encima del remoto).
    El `base` = lo último que el store confirmó (inicial, eco, apply o merge); cada decisión lo
    rebasa al `incoming`. Un apply solo ocurre con el outbox vacío; un merge lo conserva (los ecos
    tardíos de los guardados en vuelo se siguen reconociendo), **salvo** cuando el `incoming` ya
    contiene un guardado propio (`newestHeld`: `mergeContent(base, guardado, incoming)` limpio e igual al `incoming`, p. ej.
    el rebase de un guardado rechazado, cifrado o sin cifrar): ese guardado pasa a ser la base y sale del
    outbox con los anteriores, para no fusionarlo dos veces (ver «Guardado cifrado condicionado» y
    «Guardado condicionado de notas sin cifrar»).
  - **Composición IME** (teclas muertas, acentos): mientras dura no se reemplaza el contenido (rompería
    la composición). Rich: `view.composing` → se difiere como el kanban y se reintenta en
    `compositionend` (+50 ms: ProseMirror lee el texto compuesto poco después); un guardado con algo
    diferido durante la composición se reprograma si lo disparó el **timer**; si es un **flush**
    (desmontaje, cierre de ventana, poda: `SaveRun` = `'flush'`, que `createDebouncedSave` pasa al
    callback) no puede esperar — se escaparía del flush y se perderían las últimas pulsaciones —: funde
    lo diferido aunque haya composición y guarda. Raw y sticky: `compositionstart/end` en el textarea;
    se reintenta al terminar.
  - **La fusión (`mergeContent`, `lib/contentMerge.ts`; desde la etapa 6, en lugar del `merge3` por
    líneas):** la de los motores de sync (`mergeSectionText` de `electron/sectionMerge.ts`, por ítems — ver
    `sync.md` § "Modelo del sync"), con un atajo para «un lado ya contiene lo que añadió el otro y añade lo
    suyo» (el texto tecleado justo debajo de una línea del CLI no la repite). Un choque real deja **marcas ⚠️**
    con las etiquetas del renderer (`editor.conflictMarkers`: «version that was being edited» / «version
    already saved», sin hora), nunca dos líneas seguidas sin aviso. El resultado es contenido local nuevo: se
    muestra y se (re)programa su guardado. En rich se fusiona en la forma del editor
    (`mergeInEditorForm`: base y remoto pasan por parse → `htmlToMarkdown` cuando la edición ya está en esa
    forma) y `src/components/Editor/externalDoc.ts` pone el resultado en el editor.
  - **Rich (`Editor.tsx`):** `replaceDocKeepingSelection` reemplaza solo el rango cambiado
    (`findDiffStart`/`findDiffEnd`, como hace prosemirror-view; si el slice no reconstruye el doc
    exacto, reemplazo completo), con `preventUpdate` (no dispara el guardado) y `addToHistory: false`
    (Ctrl+Z no revierte en silencio el cambio remoto y lo guarda; el undo de ediciones fuera del rango
    sigue funcionando). Selección: antes del cambio se queda, después se desplaza el delta, dentro va al
    inicio del cambio; no roba el foco. Excepción del kanban: ver "Sync externo con el tablero enfocado".
  - **Raw (`NoteEditor.tsx`):** misma regla para el buffer `rawContent` (sync por `noteId/sectionId`;
    al cambiar de sección se reinicia siguiendo al store). **Toda** edición raw (tecleo, imagen,
    undo/redo propios) pasa por `scheduleRawSave`, así "hay edición local" = `rawSave.isPending()`. El
    `onBlur`, cambiar de sección, duplicar y salir de raw hacen **`rawSave.flush()`**: escriben solo una
    edición real, nunca el buffer "porque difiere del store" (antes desenfocar un textarea desfasado
    pisaba el remoto). El caret se conserva mapeando por prefijo/sufijo común
    (`mapOffsetThroughChange`, en el texto mostrado con `[image]`), restaurado en un `useLayoutEffect`.
    Al aplicar/fusionar contenido externo se **vacía** el historial undo/redo raw de esa sección (en vez
    de apilar el texto previo): Ctrl+Z no debe revertir en silencio el cambio remoto y guardarlo (y la
    coalescencia de 500 ms podía restaurar un estado anterior al cambio). Misma regla que el rich.
  - **Sticky raw (`StickyApp.tsx`):** antes escribía cada pulsación sin debounce (el eco de una
    anterior reseteaba el textarea y la siguiente guardaba sin los caracteres de en medio; además
    desbordaba el outbox). Ahora usa su propio `createDebouncedSave` (600 ms, como el raw de
    NoteEditor): `pending` real, y lo vacían el botón de cerrar (`closeWindowAfterSaving` →
    `settleNoteWrites`), `beforeunload`, el `onBlur` del textarea y el desmontaje.
  - **Recarga completa sin ir hacia atrás:** ver "Sync entre ventanas" (`keepNotesChangedDuringLoad`).
  - **Título:** sin cambios — el borrador sigue al store salvo si está sucio y enfocado; todo paso de
    sucio a limpio escribe el borrador (debounce o blur), así que una actualización saltada nunca se queda sin reaplicar
    (un renombrado remoto concurrente con un borrador sucio es last-writer-wins).

## Historial de navegación (Atrás / Adelante) (`lib/navHistory.ts` + `stores/navHistoryStore.ts`)
Los botones laterales del ratón, `Alt+←/→` (Windows/Linux) y `⌘[` / `⌘]` (macOS: `⌥←/→` es saltar
palabra) navegan como un navegador. Solo la ventana principal.
- **Lógica pura** (`lib/navHistory.ts`, tests en `tests/lib/navHistory.test.ts`): pila `entries` +
  `index` (tope `NAV_HISTORY_LIMIT` = 50, se caen las más viejas). `pushLocation` ignora la misma
  ubicación, **reescribe** la entrada actual si es el mismo sitio con otra sección (sin truncar el
  forward, como un `replaceState`) y si no trunca el forward y añade. `stepHistory` purga primero
  (`purgeLocations`: quita lo que ya no existe y funde las copias consecutivas que queden) y salta
  las entradas `skip`. Invariante: `index` = -1 **solo** con el historial vacío; si la purga se lleva
  la entrada actual pasa a la superviviente anterior, o a la siguiente si no hay anterior (con -1 y
  entradas, el siguiente push haría `slice(0, 0)` y borraría todo).
- **Ubicación** (`NavLocation`): `note` (nota del **panel activo** + su sección: `pane.sectionId`, si
  no `activeSectionByNote`), `overview` (vista de nota), `content` (vista de contenido con su `place`)
  y `brain`. Prioridad igual que el render de `App`: `contentPlace` → `brainViewOpen` → `noteViewId` →
  editor. Cambiar de pestaña en la misma nota NO crea entrada (actualiza la actual): Atrás vuelve a la
  nota en la sección donde se dejó.
- **Grabación sin instrumentar botones:** `startNavHistory()` se suscribe a `useNotesStore` (la fuente
  única de qué muestra el área principal) y en cada cambio deriva `currentLocation`; sale barato si no
  cambió (corre en cada guardado). Ignora ubicaciones de notas que el store no tiene (estados de
  transición). Un paso atrás/adelante pone el flag `navigating` mientras aplica, para no grabarse a sí
  mismo; los ajustes asíncronos posteriores (el editor fijando la sección) caen en "mismo sitio" y
  solo reescriben la entrada.
- **Aplicar:** `note` → `openNoteInActivePane(noteId, sectionId)` (acción nueva del store: la nota
  **en el panel activo**, conservando el resto del split; si ya está en otro panel, lo enfoca; misma
  danza `pendingInitialSectionId` + `noteflow:request-section` que `navigateToSection`); `overview` →
  `setNoteView`; `content` → `setContentView`; `brain` → `setBrainView(true)`.
- **Split (decisión):** el historial es uno solo y sigue al panel activo; enfocar otro panel también
  crea entrada. Atrás cambia la nota del panel activo (o enfoca el panel que ya la muestra); **no**
  restaura layouts de split cerrados/colapsados.
- **Validez al navegar:** nota borrada/podada/archivada fuera, o grupo/carpeta inexistente
  (`placeExists`) → se purga; nota cifrada **bloqueada** (sin `sessionPasswords`) → se salta pero se
  conserva (vuelve a ser alcanzable al desbloquearla). La purga es perezosa (al pulsar), no en cada
  cambio de `notes`.
- **Captura (`components/useNavHistory.ts`):** `useSwallowMouseHistoryButtons()` (en `App`, **todas**
  las ventanas) hace `preventDefault` de `mousedown`/`mouseup`/`auxclick` con `button` 3/4 en captura,
  para que Chromium nunca haga su navegación de historial (sacaría a la ventana de su ruta hash,
  `#ai-chat`, `#section-window`…). `useNavHistory(!isSticky)` (en `MainApp`) navega en el `mouseup`
  (captura) y escucha las teclas en **burbuja** saltándose `e.defaultPrevented`: dentro de una tabla
  `Alt+←/→` es mover columna (`TableKeymap` lo consume) y gana la tabla; también respeta `ownsKeys`.
- **Nada por debajo de un overlay (`lib/overlays.ts` → `hasOpenOverlay()`):** ni ratón ni teclado
  navegan con un diálogo, menú o menú contextual abierto. Se lee del DOM (sin estado por modal):
  `[aria-modal="true"]` (Confirm, Encryption, Snippets, historial de versiones, What's new…),
  `[role="menu"]` (desplegables), `[data-overlay]` (lo pone el `ContextMenu` compartido: menús de nota,
  grupo, carpeta, pie del sidebar) y los modales `fixed inset-0` con fondo `bg-black/…` (Ajustes,
  paleta, Export/Import, diálogos del editor; misma regla que espera `WhatsNewHost`). Para el ratón se
  mira también en el `mousedown`: un menú que se cierra con cualquier `mousedown` ya no está en el
  `mouseup`. Un modal nuevo debe llevar `aria-modal="true"` o ese fondo; un menú, `role="menu"` u
  `OVERLAY_PROPS`. (Ajustes y la paleta llevan ya `role="dialog"` + `aria-modal`; Ajustes además mete
  el foco en el panel al abrirse y lo devuelve al cerrarse.)
- **Desde el editor:** el `onKeyDown` del panel de `NoteEditor` hace `stopPropagation` de sus teclas
  (los listeners de `window` en burbuja no las ven; los aceleradores de la app van en captura). Deja
  pasar dos cosas: los acordes de atrás/adelante (`navKeyDirection`, exportada de `useNavHistory.ts`),
  para que `Alt+←/→` funcione con el cursor en el editor — la tabla sigue ganando porque el hook ignora
  lo que llega con `defaultPrevented` —, y `Escape` con un overlay abierto encima (si el foco se quedó
  en el panel, el Escape debe llegar al listener de `window` de Ajustes, la paleta, etc.).
  No se toca main: en Windows el renderer recibe los botones X1/X2 como `button` 3/4 y Electron no
  navega por `app-command` por defecto (escucharlo además duplicaría cada paso).

## Sync entre ventanas
Al escribir/borrar una nota, main hace broadcast (`notes-updated`) a todas las BrowserWindows.
El renderer filtra eventos de su propia ventana por `senderId`/`windowId` para evitar races.

**Varios editores de la misma nota (paneles del split, ventanas de sección, stickies) — no pisarse.**
Cada editor guardaba antes `updateNote(id, { sections })` con la lista COMPLETA construida desde su
snapshot de render: con dos editores de la misma nota, el último en escribir reescribía la sección
del otro con su copia vieja. Invariantes actuales (`notesStore.ts`):
- **Cola por nota** (`lib/keyedQueue.ts`): toda escritura de una nota (`updateNote`, `mutateSections`,
  `updateSection`, `duplicateSection`, archivar, hacer permanente, reprogramar caducidad, cifrar) pasa por una cola serial
  con clave = id de nota, y lee la nota del store **al ejecutarse**, no al llamarse. Sin cola, dos
  escrituras cercanas partían del mismo snapshot (el `set` del store ocurre tras el `await` del disco).
- **Guardar solo lo propio:** los editores (`NoteEditor`, `StickyApp`) usan
  `updateSection(noteId, sectionId, patch)` (contenido, nombre, raw, aiHidden) y
  `mutateSections(noteId, fn)` para cambios estructurales (añadir, borrar, reordenar, deshacer borrado),
  que aplican el cambio sobre la lista MÁS RECIENTE. `updateSection` sobre una sección que ya no
  existe es no-op (nunca la resucita); el "deshacer" de un borrado re-inserta esa sección en su índice
  en vez de restaurar un snapshot de toda la lista. No volver a construir `sections` completas desde un
  snapshot de render para guardar.
- **Entre procesos** (ventana de sección/sticky ↔ principal) cada renderer tiene su store; lo que evita
  pisarse es el formato v2 (un fichero por sección: el diff de `buildNoteWritePayload` solo reescribe
  las secciones que cambian respecto al store) + lo anterior. Si un `syncNote` (escritura de OTRA
  ventana) reemplaza la nota mientras nuestra escritura está en vuelo, al terminar se detecta
  (`current !== note`) y se relee del disco (`syncNote`) para no ocultar en memoria el cambio ajeno.
  Simétrico en `syncNote`: si la nota del store cambió durante sus `await` (lectura del disco o
  re-descifrado) por una escritura local, NO la pisa con su copia vieja y relee **una** vez (la
  escritura local llega al disco antes que al store); si vuelve a cambiar, se salta.
  **Lo mismo en `loadNotes`** (recarga completa: pull, Cloud, otra ventana): guarda `get().notes` antes
  de leer y, al hacer `set`, toda nota cuyo objeto del store cambió durante la carga (IPC + PBKDF2 del
  re-descifrado) **conserva la copia en memoria** — o sigue borrada; una creada durante la carga
  también se conserva — y después se le hace `syncNote` para recoger una versión del disco más nueva
  (`keepNotesChangedDuringLoad` en `lib/reloadGuard.ts`, tests en `tests/lib/reloadGuard.test.ts`;
  una copia cambiada con la misma huella, `noteFingerprint`, toma la cargada sin re-sync). Invariante:
  **el store nunca retrocede** por una recarga: los editores ya consumieron esa escritura como eco
  propio, y volver a la versión vieja la aplicaría (o la fusionaría duplicando una línea). Aplica en
  todas las ramas de `set({ notes })` (también la de ventana de sección); la guarda de "0 notas" no
  toca `notes`. Una copia conservada de una nota cuya contraseña de sesión se acaba de quitar
  (`failed` del re-descifrado) se **re-bloquea** (`relockNotes`, `sections: []`): no queda texto plano
  en memoria sin contraseña.
- **Notas cifradas — invariante:** NO se editan entre ventanas. El desbloqueo es por proceso (la
  contraseña de sesión vive en `sessionPasswords` del store de cada ventana) y cada escritura
  re-cifra el blob ENTERO desde las secciones en memoria de quien escribe. Por eso: la ventana de
  sección no se ofrece para notas cifradas (menú de sección y paleta la ocultan) y, si aun así le
  llega una (hash viejo, o la nota se cifró con la ventana abierta), la muestra en **solo lectura**
  (descifrado local, sin contraseña en el store), igual que la sticky. Los paneles del split sí
  pueden editarla: comparten proceso, contraseña y cola.
- **Recarga con contraseña en sesión:** `loadNotes` y `syncNote` parsean del disco la nota cifrada
  con `sections: []`. Si hay contraseña de sesión se **re-descifra** con ella
  (`lib/encryptedSession.ts` → `redecryptWithSession`); si falla, se quita la contraseña (vuelve a
  bloqueada). Defensa adicional: `applyNoteUpdate`/`mutateSections` (y por tanto `updateSection`)
  **rechazan** escribir secciones de una nota cifrada sin secciones descifradas en memoria o que la
  dejaría sin secciones (`isUnsafeEncryptedSectionsWrite`, no-op + `console.warn`) — re-cifrar desde
  `[]` + la sección editada borraría el resto; y `NoteEditor` muestra la vista bloqueada si la nota
  cifrada tiene contraseña pero 0 secciones (nunca "desbloqueada pero vacía").
- **Guardado cifrado condicionado (QA 43bgn):** guardar una nota cifrada tarda (PBKDF2 al cifrar) y la
  recarga tras un pull también (PBKDF2 al re-descifrar): durante ~1 s el store puede seguir con la copia
  de antes del pull. Un guardado hecho desde ella reescribía el `note.md` entero — metadatos de fuera del
  cifrado (título, grupo, carpeta, favorito…) **y** el ciphertext bajado — y el sync lo subía como una
  edición normal encima de lo bajado: el cambio remoto se perdía sin copia de conflicto (main ya había
  tomado lo bajado como base). Por eso `applyNoteUpdate` escribe las notas cifradas con
  `writeEncryptedUpdate`: el payload lleva `expectNoteMd` = `note.raw` de la copia de la que sale la
  edición, y main (`applyNoteWrite`, comprobación y escritura en el mismo tramo síncrono: un pull no puede
  colarse) no escribe nada si el `note.md` del disco es otro (`{ ok: false, changed: true }`). Entonces el
  store relee la nota (`readEncryptedFromDisk`: solo descifra si cambió el ciphertext), **rebasa** la
  edición sobre ella (`rebaseNotePatch` / `rebaseSections` en `lib/encryptedSession.ts`: los campos que la
  edición no cambió salen del disco; secciones en tres vías — la que cambió un solo lado toma ese lado, la
  que cambiaron los dos se fusiona por ítems como el editor — `mergeInEditorForm`/`mergeContent` de
  `lib/contentMerge.ts`, la fusión de los motores —, una borrada en un lado y editada en el otro se conserva;
  el mismo texto escrito distinto en los dos lados queda entre marcas ⚠️, sin aviso en la tarjeta) y
  reintenta; al tercer rechazo escribe sin condición (`ENCRYPTED_WRITE_TRIES`). Si en el disco ya no está
  cifrada, o la contraseña de sesión ya no la descifra (cambiada en otro equipo), **no escribe** y hace
  `syncNote` (sin cifrar: el editor fusiona su edición en esa versión; otra contraseña: la nota se
  re-bloquea y se pierde lo tecleado desde el último guardado — re-cifrar con la vieja desharía el cambio
  de contraseña y tiraría el contenido remoto); si la carpeta ya no existe, escribe como antes (la
  recrea). **Editor:** lo que vuelve al store es su guardado ya combinado con lo remoto, que no es un eco;
  `resolveExternalContent` (`lib/externalContentSync.ts`, rama `merge`) toma como base el guardado más
  nuevo del outbox que ese contenido ya incluye (`holdsSave`/`newestHeld`: `mergeContent(base, guardado, entrante)` limpio e igual al
  entrante) y lo saca del outbox con los anteriores — si no, fusionaría contra la base vieja y repetiría
  la línea tecleada desde ese guardado. Vale para todas las notas; un cambio externo de verdad no cumple
  la condición y sigue con la base vieja. Las etiquetas siguen saliendo del
  contenido (`extractTags`), como en las notas sin cifrar: un `tags:` editado a mano sin `#tag` en el texto
  se pierde en el siguiente guardado, de cualquier nota. Las notas sin cifrar también van condicionadas,
  por fichero (ver el punto siguiente). Tests: `tests/stores/notesStoreEncryptedRebase.test.ts` y
  `tests/lib/encryptedSession.test.ts`.
- **Guardado condicionado de notas sin cifrar (pérdida con el CLI, QA 2026-11-22):** el CLI
  (`noteflow add … --section X`, o el `task finish/report` de un agente) que escribe en la sección que el
  usuario está tecleando, entre la pulsación y el guardado con debounce, ya está en disco cuando sale el
  guardado, pero el store aún no lo tiene (el watcher avisa ~150 ms después): el guardado lo pisaba a
  ciegas. Ahora `applyNoteUpdate` escribe las notas sin cifrar con `writePlainUpdate`: el payload lleva
  `expectFiles` (`expectedDiskFiles` en `noteUtils.ts`) = para `note.md` y cada fichero que escribe o
  borra, el texto que la copia del store tiene de él (`note.raw`; el contenido de la sección; `''` para
  uno nuevo). main (`applyNoteWrite`, misma pasada síncrona que la escritura) compara con
  `changedExpectedFiles` (`electron/notesWatchFilter.ts`: BOM/CRLF no cuentan, fichero ausente = vacío)
  y, si alguno difiere, no escribe nada (`{ ok: false, changed: true }`). Entonces el store relee la nota
  (`readPlainFromDisk`), rebasa la edición con el mismo `rebaseNotePatch` de las cifradas (base = la copia
  del store, ours = la edición, theirs = el disco) y reintenta tras una pausa corta creciente
  (`noteWriteBackoffMs`: 25, 50, 75, 100 ms). Una relectura fallida (en Windows el tmp+rename atómico del
  CLI sobre `note.md` puede hacer fallar una lectura un instante) cuenta como un intento más, desde la
  misma base. Tras `NOTE_WRITE_TRIES` (5) intentos condicionados rechazados escribe el último rebase sin
  condición, con un `console.warn` explícito. Si en el disco la nota ya está cifrada no escribe (no deja
  texto plano encima) y hace `syncNote`; si la carpeta ya no tiene `note.md` (main lo comprueba con
  `existsSync` y responde `gone: true`, no por una lectura fallida), escribe sin condición como antes: la
  edición la recrea. **Alcance de la garantía:** la comprobación y la escritura de main van en una misma
  pasada síncrona, así que un pull de la propia app no puede colarse entre ambas; **otro proceso** (el CLI)
  sí podría, en los microsegundos que las separan — eso no se cierra aquí (haría falta un bloqueo
  compartido con el CLI). Cubre también otra ventana (sticky,
  ventana de sección) que escribió la nota y aún no llegó al store. El editor recibe el resultado como
  contenido externo y lo fusiona con lo tecleado desde entonces (outbox, ver arriba). Para que eso no
  repita líneas, `mergeContent` resuelve sin conflicto el caso en que un lado ya contiene lo que añadió el
  otro y añade lo suyo (los dos añadieron «x» en el mismo punto y uno además «y» → «x y»). Solo `applyNoteUpdate` (todo lo
  que edita secciones, título, favorito, grupo…) va condicionado; las escrituras de solo metadatos
  (`archiveNote`, `makeNotePermanent`, `setNoteExpiry`), las de creación y las de cifrar/descifrar siguen
  a ciegas. Tests: `tests/stores/notesStorePlainRebase.test.ts`; el watcher que complementa esto
  (escritura del CLI **después** del guardado) en § "fs.watch de cambios externos".
- **Título:** el borrador del título solo se protege de actualizaciones del store si está *sucio*
  (`titleDirtyRef`) y el blur solo escribe si está sucio — un input enfocado pero inactivo (p. ej. en
  otra ventana) sigue el título editado en otro panel y no lo revierte al perder el foco.
- **Contenido de la sección abierta:** los editores (rich, raw, sticky) aplican o fusionan el contenido
  externo también con el foco puesto — ver "Sync de contenido externo en los editores".
- **Notas vinculadas** (archivo de texto externo): mismo `notes-updated`, pero con la ruta del ARCHIVO; `syncNote` la
  desvía a `syncLinkedNote` (decisión apply/keep/conflict) — ver "Notas vinculadas".
- **Riesgo residual asumido:** cambios estructurales simultáneos en dos procesos (p. ej. borrar una
  sección en una ventana mientras la otra escribe `note.md` con la lista vieja en el mismo instante)
  pueden dejar `note.md` con una sección cuyo fichero ya no existe; mismo riesgo que ya había con stickies.
- **Alarmas:** solo la ventana principal (y las stickies, por histórico) llaman a `scheduleAlarms`;
  la ventana de sección no. Para que un deadline creado en una ventana de sección se programe, el
  `syncNote` de la ventana principal re-registra el set completo cuando cambian las alarmas de esa nota.

## fs.watch de cambios externos
main observa el dir de notas con `fs.watch` (debounce 150ms) para detectar cambios del CLI o
de la sincronización desde otro dispositivo. Los writes propios no deben volver como externos (bucles):

- **Guardados de nota (`applyNoteWrite`) — por contenido, no por tiempo:** main recuerda el hash de lo
  último que escribió en cada fichero (`ownNoteWrites`, clase `OwnNoteWrites` de
  `electron/notesWatchFilter.ts`; `null` = lo borró). Los eventos de una carpeta de nota se acumulan en
  su debounce y, al disparar (nunca sobre el evento crudo: Windows dispara varios por escritura y puede
  haber una a medias), `settleNoteDirEvents` lee cada fichero: si sus bytes son los que escribimos es
  eco; si difieren, o no hay registro, es externo → `noteExternalChange` (catch-up en vivo) + broadcast
  `notes-updated` como siempre. Un evento de la carpeta en sí es eco si la escribimos y su `note.md`
  sigue ahí. Un fichero visto distinto se olvida (si luego vuelven nuestros bytes — un pull que los
  restaura — también es externo). Entradas con TTL de 60 s (solo acota memoria). Antes era una ventana
  de 1,5 s en la que se ignoraba **toda** la carpeta: con el guardado ~400 ms tras cada tecla, la carpeta
  que se estaba editando quedaba ciega ~2 s tras la última pulsación y un `noteflow add` en ese
  intervalo se perdía al siguiente guardado (lo que el watcher no ve a tiempo lo cubre el guardado
  condicionado, § "Guardado condicionado de notas sin cifrar"). El broadcast de la propia escritura
  sigue llevando `senderId` y la ventana emisora lo ignora.
- **Metadatos de grupos** (`groups.json`, `folders.json`, `note-order.json`), desde P1 también por
  contenido: la app los escribe con `writeRootMetadata` (atómico, bajo el lock del fichero) y apunta el hash
  en `ownRootWrites`; el watcher junta los eventos de los tres y emite `groups-updated` en cuanto alguno no
  es la última escritura propia (`groupsMetadataChanged`, `notesWatchFilter.ts`). Antes la ventana ciega de
  1,5 s tiraba una escritura del CLI que cayera justo detrás de un guardado de la app.
- **El resto de escritores de la app** (borrar nota, importar, caducidad de temporales, archivo por
  cambio de origen, `agent.md`) siguen con la ventana de 1,5 s de `markInternalWrite` /
  `recentInternalWrites`.

- **Carpetas de nota:** debounce por carpeta → `notes-updated` con la ruta de la carpeta (o sin ruta si
  desapareció). En Linux no hay `fs.watch` recursivo: watcher de la raíz + uno por carpeta de nota.
- **Ficheros de la raíz:** se ignoran (json, README, marcador) **salvo los metadatos de grupos**
  (`groups.json`, `folders.json`, `note-order.json` — `isGroupsMetadataFile` en
  `electron/notesWatchFilter.ts`, con test). Un cambio externo (el CLI) emite, con debounce de 150 ms
  y una sola clave para los tres, el evento ligero **`groups-updated`**, y el renderer recarga solo
  `groupsStore.loadGroups()`. Sin esto, la siguiente acción de grupos de la app reescribía la lista
  entera desde memoria y deshacía (y subía con el sync) lo hecho por el CLI. `applyGroupsSet`,
  `applyFoldersSet` y `note-order:set` escriben por `writeRootMetadata` y se reconocen por contenido
  (arriba). Los pulls de sync no se apuntan (escriben desde `githubSync.ts`/`cloudSync.ts`): el
  `groups-updated` extra se suma a su `notes-updated` y es una recarga de solo lectura, inofensiva. Queda
  una ventana de ~150 ms + IPC en la que una acción de grupos de la app parte todavía del array viejo. Escrituras atómicas tmp+rename: el temporal no coincide y el `rename`
  final llega con el nombre real (las dos ramas del watcher ven los ficheros de la raíz).
- **Subida de lo que cambió otro proceso (catch-up en vivo):** además de recargar, un cambio externo de
  un `.md` de una carpeta de nota (secciones, `note.md`, `agent.md`) alimenta `noteExternalChange` de
  `main.ts`, que lo sube con el sync activo a los ~4 s si difiere de su base (la misma que la del CLI) y
  ningún comando del CLI lo está enviando — ver
  `.agents/context/sync/edge-cases.md` § "Catch-up en vivo de cambios externos".
- **Ventana de 1,5 s:** una escritura externa que caiga justo dentro de la ventana de
  `recentInternalWrites` de una escritura propia del mismo fichero se pierde. Afecta a los escritores que
  siguen con la ventana (metadatos de grupos, `agent.md` —solo su propia marca: un guardado de la nota no
  la oculta—, y las carpetas recién borradas/importadas/archivadas); **ya no** a los guardados de nota,
  que se distinguen por contenido.
- **Escribir el metadato antes de otros awaits:** las acciones de `groupsStore` escriben
  `groups.json`/`folders.json` justo tras el `set` del store. `deleteGroup`/`deleteFolder` lo hacen
  ANTES de desagrupar sus notas (como `group delete` del CLI): una recarga entre medias releería el
  fichero viejo y resucitaría el grupo. Si falla a medias, las notas con ids huérfanos salen como sin
  grupo (`sidebarGroups.ts` los ignora). **Carrera residual:** un `loadGroups()` cuya lectura ya
  estaba en vuelo (unos ms) puede aterrizar tras el `set` y devolver al store la lista vieja (el disco
  queda bien hasta la siguiente acción de grupos, que reescribe la lista vieja desde memoria y deshace
  la anterior); no se protege.
- **Notas vinculadas:** los archivos externos vinculados NO pasan por este watcher (viven fuera del dir de
  notas): `electron/linkedNotes.ts` vigila la carpeta padre de cada uno — ver "Notas vinculadas" abajo.
