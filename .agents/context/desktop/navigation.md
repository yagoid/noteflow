# Paneles, historial de navegación y cambios externos

- [Vista dividida por paneles](#vista-dividida-por-paneles)
- [Sync de contenido externo en los editores](#sync-de-contenido-externo-en-los-editores)
- [Historial de navegación (Atrás / Adelante)](#historial-de-navegación-atrás--adelante)
- [Sync entre ventanas](#sync-entre-ventanas)
- [fs.watch de cambios externos](#fswatch-de-cambios-externos)

## Vista dividida por paneles

`src/lib/paneUtils.ts` (pura, `tests/lib/paneUtils.test.ts`) + `notesStore`. El área del editor muestra uno
o más paneles `{paneId, noteId, sectionId?}` (`openPanes` + `activePaneId`). `activeNoteId` es la nota del
panel activo y se deriva en cada cambio de layout con `layoutState()`: mucho código sigue leyéndolo. La
misma nota puede estar en varios paneles, cada uno en su sección.

### Indexado por `paneId`

`key`, `data-pane-id`, anchos (`paneWidths`), reordenado y panel activo van por `paneId`, no por nota. El
panel activo (`isPaneActive` de `NoteEditor`) decide quién atiende `Ctrl+T/W/M/F/S/Tab`.

### Sección del panel

`sectionId` del panel = la sección que muestra ahora (`NoteEditor` llama a `setPaneSection` al cambiar,
junto a `rememberActiveSection`). Al montar, el editor elige: request pendiente →
`pendingInitialSectionId` → sección del panel → recordada por nota → primera.

### Abrir y enfocar

- `openNoteInSplit(noteId, sectionId?)`: con sección («Open section alongside», Ctrl+clic en un tag de
  sección) abre un panel nuevo aunque la nota ya esté abierta, salvo que exista uno exactamente en esa
  nota+sección. Sin sección, si la nota ya está en un panel lo enfoca (abrir la nota entera dos veces solo
  duplicaría la vista). Cierra las vistas a pantalla completa.
- `setActiveNote(id)` enfoca el panel de esa nota o colapsa a un único panel reutilizando el `paneId`
  activo, para que el editor no se remonte al cambiar de nota. `setOpenNoteIds(ids)` (legacy, overviews y
  cerebro) reutiliza paneles por nota.
- `noteflow:request-section` acepta `paneId` opcional. Sin él lo atiende un solo panel: el activo de esa
  nota, si no el primero de esa nota y, si no está abierta, el activo (el que `setActiveNote` reutilizará).

### Borrado y recarga

`removeNotesFromLayout` quita los paneles de la nota y conserva los demás. Si otro panel o ventana borra la
sección activa de un panel, `NoteEditor` cae a la primera sección y resetea el buffer raw; si no, el
siguiente tecleo escribiría el texto de la sección borrada en la nueva. `loadNotes` en una recarga completa
conserva los paneles y solo poda los de notas desaparecidas. Al arrancar, `uiState.activeNoteId/
activeSectionId` crea el panel inicial.

### Poda de notas vacías y guardados pendientes

`src/lib/pendingEdits.ts` (tests en `tests/lib/pendingEdits.test.ts`). Al salir de una nota (sidebar, o
clic en otro panel) `maybePruneOnLeave` borra la nota si sigue con título por defecto y secciones vacías
(solo en la ventana principal). Los editores guardan con debounce y mientras tanto el store tiene el texto
viejo, así que una nota recién tecleada parecía vacía y se perdía. Invariantes:

- Cada debounce es un `createDebouncedSave()` que se registra mientras está pendiente, con nota y sección
  capturadas al programarlo (al disparar el panel puede mostrar otra nota). Reprogramar para otro destino
  ejecuta el pendiente en vez de descartarlo.
- `maybePruneOnLeave` hace `flushPendingEdits(noteId)` antes de mirar la nota, y `pruneEmptyNote` corre en
  la cola de la nota (`noteWriteQueue`), detrás de esas escrituras: re-comprueba `isPrunable` con el store al
  día, no borra si hay un guardado pendiente ni si la nota volvió a ser la activa.
- `Editor` y `NoteEditor` hacen flush al desmontarse. Los botones de cerrar de la ventana de sección y de la
  sticky usan `closeWindowAfterSaving()` (flush + esperar a que la cola se vacíe, máximo 2 s). Para el resto
  de cierres (Alt+F4, salir) `App` hace `flushPendingEdits()` en `beforeunload`: best effort, puede no salir
  si hay otra escritura de esa nota en vuelo o la nota está cifrada (espera a `encryptSections`).

## Sync de contenido externo en los editores

`src/lib/externalContentSync.ts` (tests en `tests/lib/externalContentSync.test.ts`). Cuando el store trae
otro `content` para la sección abierta (otro panel o ventana, pull de GitHub, Cloud realtime, CLI), cada
editor distingue los ecos de sus propios guardados de las actualizaciones genuinas, y aplica o fusiona
estas también con el foco puesto. Saltarse la actualización con el foco hacía que la siguiente pulsación
guardara el texto viejo encima del remoto sin aviso.

### Outbox de guardados propios

- Cada guardado entregado al store se apunta (`recordSave`). Comparación exacta, espacios incluidos
  (`sameContent`): los ficheros de sección se escriben tal cual. Solo se normaliza lo que normaliza una
  relectura del disco (BOM, CRLF → LF), para que el eco que vuelve por `loadNotes` case.
- «No hay nada que guardar» = igual a lo último entregado (`lastHandedOff`/`needsSave`), no al store: con
  «ab» en cola, Backspace vuelve al «a» del store y ese «a» hay que escribirlo. Lo decide el propio editor
  (`saveContent` de `Editor.tsx`, `scheduleRawSave`); `handleSectionContentChange` (`NoteEditor`) y
  `handleContentChange` (sticky) no comparan con el store.
- Lo que no cambia nada no se apunta: una entrada rancia se tragaría luego una actualización que volviera a
  ese texto. `OUTBOX_LIMIT` (200) está muy por encima de lo alcanzable: una entrada desalojada cuyo eco
  llegara se fusionaría como externa duplicando texto.

### Decisión: echo, same, apply o merge

`decideExternalContent` / `resolveExternalContent`:

- **echo** si coincide con una entrada del outbox (se descartan ella y las anteriores): no se toca nada.
- **same** si el editor ya lo muestra (en rich, también si el doc parseado es `eq`: otra serialización del
  mismo doc no mueve el caret).
- **apply** si no hay edición local en vuelo: se aplica aunque tenga el foco. Solo con el outbox vacío.
- **merge** si hay debounce pendiente o un guardado propio sin eco (aplicar tal cual lo quitaría del editor
  y luego aterrizaría encima del remoto). El `base` es lo último que el store confirmó y cada decisión lo
  rebasa al entrante. Un merge conserva el outbox, salvo cuando el entrante ya contiene un guardado propio
  (`newestHeld`: `mergeContent(base, guardado, entrante)` limpio e igual al entrante, p. ej. el rebase de
  un guardado rechazado): ese guardado pasa a ser la base y sale del outbox con los anteriores, para no
  fusionarlo dos veces (§ "Guardado cifrado condicionado").

### Composición IME

Mientras dura una composición (teclas muertas, acentos) no se reemplaza el contenido. Rich: `view.composing`
→ se difiere y se reintenta en `compositionend` (+50 ms: ProseMirror lee el texto compuesto poco después).
Un guardado con algo diferido se reprograma si lo disparó el timer; si es un flush (`SaveRun` = `'flush'`:
desmontaje, cierre, poda) no puede esperar, funde lo diferido y guarda. Raw y sticky: `compositionstart/end`
en el textarea.

### Fusión

`mergeContent` (`src/lib/contentMerge.ts`) es la fusión por ítems de los motores de sync
(`mergeSectionText` de `electron/sectionMerge.ts`, `.agents/context/sync.md` § "La fusión de una sección, por ítems") con un
atajo para «un lado ya contiene lo que añadió el otro y añade lo suyo». Un choque real deja marcas ⚠️ con las
etiquetas del renderer (`editor.conflictMarkers`), nunca dos líneas seguidas sin aviso. El resultado es
contenido local nuevo: se muestra y se programa su guardado. En rich se fusiona en la forma del editor
(`mergeInEditorForm`) y `src/components/Editor/externalDoc.ts` lo pone en el editor.

### Rich, raw y sticky

- **Rich (`Editor.tsx`):** `replaceDocKeepingSelection` reemplaza solo el rango cambiado, con
  `preventUpdate` (no dispara el guardado) y `addToHistory: false` (Ctrl+Z no debe revertir en silencio el
  cambio remoto y guardarlo). No roba el foco. Excepción del kanban:
  `.agents/context/editor/markdown.md` § "Sync externo con el tablero enfocado".
- **Raw (`NoteEditor.tsx`):** toda edición raw (tecleo, imagen, undo/redo propios) pasa por
  `scheduleRawSave`, así «hay edición local» = `rawSave.isPending()`. `onBlur`, cambiar de sección, duplicar
  y salir de raw hacen `rawSave.flush()`: escriben solo una edición real, nunca el buffer «porque difiere del
  store». El caret se mapea por prefijo/sufijo común (`mapOffsetThroughChange`). Al aplicar o fusionar
  contenido externo se vacía el historial undo/redo raw de esa sección, por la misma razón que en rich.
- **Sticky raw (`StickyApp.tsx`):** su propio `createDebouncedSave`; lo vacían el botón de cerrar,
  `beforeunload`, el `onBlur` y el desmontaje. Escribir cada pulsación sin debounce perdía caracteres (el eco
  de una reseteaba el textarea) y desbordaba el outbox.
- **Título:** el borrador sigue al store salvo si está sucio y enfocado; todo paso de sucio a limpio escribe
  el borrador, así que una actualización saltada nunca se queda sin reaplicar. Un renombrado remoto
  concurrente con un borrador sucio es last-writer-wins.

## Historial de navegación (Atrás / Adelante)

`src/lib/navHistory.ts` (pura, `tests/lib/navHistory.test.ts`) + `src/stores/navHistoryStore.ts`. Botones
laterales del ratón, `Alt+←/→` (Windows/Linux) y `⌘[`/`⌘]` (macOS, donde `⌥←/→` es saltar palabra). Solo
la ventana principal.

### Pila e invariante del índice

`pushLocation` ignora la misma ubicación, reescribe la entrada actual si es el mismo sitio con otra sección
(como `replaceState`, sin truncar el forward) y si no trunca el forward y añade. `stepHistory` purga primero
(`purgeLocations`) y salta las entradas `skip`. Invariante: `index` = -1 solo con el historial vacío; si la
purga se lleva la entrada actual pasa a la anterior superviviente (o a la siguiente). Con -1 y entradas, el
siguiente push haría `slice(0, 0)` y borraría todo.

### Ubicación y grabación

`NavLocation`: `note` (nota del panel activo + su sección), `overview`, `content` (con su `place`) y
`brain`, con la misma prioridad que el render de `App`. Cambiar de pestaña en la misma nota actualiza la
entrada actual. `startNavHistory()` se suscribe a `useNotesStore` y deriva la ubicación en cada cambio, sin
instrumentar botones; ignora notas que el store no tiene. Un paso atrás/adelante pone `navigating` para no
grabarse a sí mismo; los ajustes asíncronos posteriores caen en «mismo sitio». Aplicar `note` usa
`openNoteInActivePane` (la nota en el panel activo, conservando el resto del split).

### Split

Decisión: un solo historial que sigue al panel activo; enfocar otro panel también crea entrada. Atrás
cambia la nota del panel activo (o enfoca el panel que ya la muestra); no restaura layouts de split
cerrados.

### Validez al navegar

Nota borrada, podada o archivada, o grupo/carpeta inexistente (`placeExists`) → se purga. Nota cifrada
bloqueada → se salta pero se conserva. La purga es perezosa (al pulsar).

### Captura de ratón y teclado

`src/components/useNavHistory.ts`. `useSwallowMouseHistoryButtons()` (en `App`, todas las ventanas) hace
`preventDefault` de los botones 3/4 en captura para que Chromium nunca navegue su historial: sacaría a la
ventana de su ruta hash (`#ai-chat`, `#section-window`…). `useNavHistory` navega en el `mouseup` y escucha
las teclas en burbuja saltándose `defaultPrevented`: dentro de una tabla `Alt+←/→` mueve la columna y gana
la tabla. No se toca main: en Windows X1/X2 llegan como botones 3/4 y escuchar también `app-command`
duplicaría cada paso.

### Nada por debajo de un overlay

`hasOpenOverlay()` (`src/lib/overlays.ts`) lee del DOM: `[aria-modal="true"]`, `[role="menu"]`,
`[data-overlay]` (el `ContextMenu` compartido) y los modales `fixed inset-0` con fondo `bg-black/…`. Para el
ratón se mira también en el `mousedown` (un menú se cierra con cualquier `mousedown`). Un modal nuevo debe
llevar `aria-modal="true"` o ese fondo; un menú, `role="menu"` u `OVERLAY_PROPS` (el tour «What's new»
depende de la misma regla).

### Desde el editor

El `onKeyDown` del panel de `NoteEditor` hace `stopPropagation` de sus teclas. Deja pasar los acordes de
atrás/adelante (`navKeyDirection`) para que funcionen con el cursor en el editor, y `Escape` con un overlay
abierto encima (debe llegar al listener de `window` de Ajustes, la paleta, etc.).

## Sync entre ventanas

Al escribir o borrar una nota, main difunde `notes-updated` a todas las ventanas; cada renderer ignora los
de su propia ventana por `senderId`/`windowId`. Varios editores de la misma nota (paneles, ventanas de
sección, stickies) no deben pisarse; invariantes en `notesStore.ts`.

### Cola por nota

`src/lib/keyedQueue.ts`: toda escritura de una nota (`updateNote`, `mutateSections`, `updateSection`,
duplicar, archivar, hacer permanente, reprogramar caducidad, cifrar) pasa por una cola serial por id de nota
y lee la nota del store al ejecutarse, no al llamarse. Sin cola, dos escrituras cercanas partían del mismo
snapshot.

### Guardar solo lo propio

Los editores usan `updateSection(noteId, sectionId, patch)` y `mutateSections(noteId, fn)` para cambios
estructurales, que aplican el cambio sobre la lista más reciente. `updateSection` sobre una sección que ya
no existe es no-op (nunca la resucita); deshacer un borrado re-inserta esa sección en su índice. Nunca
construir `sections` completas desde un snapshot de render para guardar: el último editor en escribir
reescribiría la sección del otro.

### Entre procesos y recarga sin ir hacia atrás

Cada renderer tiene su store; lo que evita pisarse entre procesos es el formato v2 (un fichero por sección:
`buildNoteWritePayload` solo reescribe las que cambian) más lo anterior.

- Si un `syncNote` (escritura de otra ventana) reemplaza la nota mientras nuestra escritura está en vuelo,
  al terminar se detecta (`current !== note`) y se relee del disco. Simétrico en `syncNote`: si la nota
  cambió por una escritura local durante sus `await`, no la pisa y relee una vez.
- `loadNotes` (pull, Cloud, otra ventana) guarda `get().notes` antes de leer y, al hacer `set`, toda nota
  cambiada durante la carga conserva la copia en memoria (o sigue borrada; una creada durante la carga
  también se conserva) y luego se le hace `syncNote` (`keepNotesChangedDuringLoad` en
  `src/lib/reloadGuard.ts`, testeada). Invariante: el store nunca retrocede por una recarga, porque los
  editores ya consumieron esa escritura como eco propio y volver atrás la aplicaría o la fusionaría
  duplicando una línea. Aplica en todas las ramas de `set({ notes })`.
- Una copia conservada de una nota cuya contraseña de sesión se acaba de quitar se re-bloquea
  (`relockNotes`): no queda texto plano en memoria sin contraseña.

### Notas cifradas entre ventanas

Invariante: no se editan entre ventanas. El desbloqueo es por proceso (`sessionPasswords` del store de cada
ventana) y cada escritura re-cifra el blob entero desde las secciones en memoria de quien escribe. Por eso la
ventana de sección no se ofrece para notas cifradas y, si le llega una, la muestra en solo lectura, como la
sticky. Los paneles del split sí pueden editarla: comparten proceso, contraseña y cola.

### Recarga con contraseña en sesión

`loadNotes` y `syncNote` parsean la nota cifrada con `sections: []` y, con contraseña de sesión, la
re-descifran (`redecryptWithSession`, `src/lib/encryptedSession.ts`); si falla, se quita la contraseña.
Defensa: `applyNoteUpdate`/`mutateSections` rechazan escribir secciones de una nota cifrada sin secciones
descifradas o que la dejaría sin secciones (`isUnsafeEncryptedSectionsWrite`): re-cifrar desde `[]` + la
sección editada borraría el resto. `NoteEditor` muestra la vista bloqueada si hay contraseña pero 0
secciones.

### Guardado cifrado condicionado

Guardar una nota cifrada y re-descifrarla tras un pull tardan (PBKDF2): durante ~1 s el store puede tener la
copia de antes del pull, y un guardado desde ella reescribiría `note.md` entero (metadatos y ciphertext
bajado) y el sync lo subiría encima de lo bajado, sin copia de conflicto. Por eso `applyNoteUpdate` usa
`writeEncryptedUpdate`:

- El payload lleva `expectNoteMd` = `note.raw` de la copia de la que sale la edición. Main
  (`applyNoteWrite`) compara y escribe en el mismo tramo síncrono (un pull no puede colarse) y, si el
  `note.md` del disco es otro, no escribe (`{ ok: false, changed: true }`).
- El store relee la nota (`readEncryptedFromDisk`), rebasa la edición (`rebaseNotePatch` /
  `rebaseSections`: lo que la edición no cambió sale del disco; una sección cambiada en los dos lados se
  fusiona por ítems con `mergeContent`; una borrada en un lado y editada en el otro se conserva) y reintenta.
  Al tercer rechazo escribe sin condición (`ENCRYPTED_WRITE_TRIES`).
- Si en disco ya no está cifrada o la contraseña de sesión ya no la descifra (cambiada en otro equipo), no
  escribe y hace `syncNote`: sin cifrar, el editor fusiona su edición; con otra contraseña la nota se
  re-bloquea y se pierde lo tecleado desde el último guardado (re-cifrar con la vieja desharía el cambio de
  contraseña). Si la carpeta ya no existe, escribe y la recrea.
- Lo que vuelve al editor es su guardado ya combinado con lo remoto, que no es un eco: lo resuelve la rama
  `merge` con `newestHeld` (§ "Decisión: echo, same, apply o merge").
- Las etiquetas salen del contenido (`extractTags`) en todas las notas: un `tags:` editado a mano sin `#tag`
  en el texto se pierde en el siguiente guardado.

Tests: `tests/stores/notesStoreEncryptedRebase.test.ts`, `tests/lib/encryptedSession.test.ts`.

### Guardado condicionado de notas sin cifrar

Un `noteflow add … --section X` (o el `task finish/report` de un agente) que escribe en la sección que el
usuario teclea, entre la pulsación y el guardado con debounce, ya está en disco pero no en el store (el
watcher avisa ~150 ms después); el guardado lo pisaba. `applyNoteUpdate` usa `writePlainUpdate`:

- El payload lleva `expectFiles` (`expectedDiskFiles` en `noteUtils.ts`): para `note.md` y cada fichero que
  escribe o borra, el texto que tiene la copia del store (`''` para uno nuevo). Main compara con
  `changedExpectedFiles` (`electron/notesWatchFilter.ts`: BOM/CRLF no cuentan, ausente = vacío) en la misma
  pasada síncrona que la escritura y, si alguno difiere, no escribe.
- El store relee (`readPlainFromDisk`), rebasa con el mismo `rebaseNotePatch` y reintenta con pausa
  creciente (`noteWriteBackoffMs`). Una relectura fallida (en Windows el tmp+rename del CLI puede hacer
  fallar una lectura un instante) cuenta como intento. Tras `NOTE_WRITE_TRIES` escribe el último rebase sin
  condición con un `console.warn`.
- Si en disco ya está cifrada, no escribe texto plano encima y hace `syncNote`. Si la carpeta ya no tiene
  `note.md` (`gone: true`, comprobado con `existsSync`, no por una lectura fallida) escribe y la recrea.
- Alcance: un pull de la propia app no puede colarse entre comprobación y escritura; otro proceso (el CLI)
  sí, en los microsegundos que las separan (cerrarlo exigiría un bloqueo compartido con el CLI). Cubre
  también otra ventana que escribió y aún no llegó al store.
- Solo `applyNoteUpdate` va condicionado; `archiveNote`, `makeNotePermanent`, `setNoteExpiry`, las
  creaciones y cifrar/descifrar siguen a ciegas.

Tests: `tests/stores/notesStorePlainRebase.test.ts`. La escritura del CLI después del guardado la cubre el
watcher (§ "fs.watch de cambios externos").

### Título, notas vinculadas y riesgo residual

- El borrador del título solo se protege del store si está sucio (`titleDirtyRef`) y el blur solo escribe
  si está sucio: un input enfocado pero inactivo sigue el título editado en otro panel.
- Las notas vinculadas llegan por el mismo `notes-updated` con la ruta del archivo; `syncNote` las desvía a
  `syncLinkedNote` (`.agents/context/notes/linked.md` § "Cambios externos y eco").
- Riesgo asumido: cambios estructurales simultáneos en dos procesos (borrar una sección en una ventana
  mientras otra escribe `note.md` con la lista vieja) pueden dejar `note.md` con una sección sin fichero.

### Alarmas

Solo la ventana principal y las stickies llaman a `scheduleAlarms`; la ventana de sección no. Para que un
deadline creado en una ventana de sección se programe, el `syncNote` de la principal re-registra el set
completo cuando cambian las alarmas de esa nota.

## fs.watch de cambios externos

Main observa el dir de notas con `fs.watch` (debounce de 150 ms) para ver los cambios del CLI y del sync. Las
escrituras propias no deben volver como externas.

### Guardados de nota: eco por contenido

`applyNoteWrite` apunta el hash de lo último que escribió en cada fichero (`OwnNoteWrites` de
`electron/notesWatchFilter.ts`; `null` = lo borró). Los eventos de una carpeta se acumulan en su debounce y
al disparar (nunca sobre el evento crudo: Windows dispara varios por escritura y puede haber una a medias)
`settleNoteDirEvents` lee cada fichero: si sus bytes son los que escribimos es eco; si no, es externo →
`noteExternalChange` + `notes-updated`. Un fichero visto distinto se olvida (si luego vuelven nuestros bytes
por un pull, también es externo). Motivo de no usar una ventana de tiempo: con un guardado cada ~400 ms la
carpeta en edición quedaba ciega y un `noteflow add` en ese intervalo se perdía.

### Metadatos de grupos

`groups.json`, `folders.json`, `note-order.json` (`isGroupsMetadataFile`, testeada). La app los escribe con
`writeRootMetadata` (atómico, bajo el lock del fichero) y apunta el hash en `ownRootWrites`; el watcher junta
los eventos de los tres con una sola clave y emite `groups-updated` si alguno no es la última escritura
propia (`groupsMetadataChanged`). El renderer recarga solo `groupsStore.loadGroups()`; sin esto, la
siguiente acción de grupos de la app reescribía la lista entera desde memoria y deshacía (y subía) lo hecho
por el CLI. Los pulls de sync no se apuntan: su `groups-updated` extra es una recarga inofensiva. Queda una
ventana de ~150 ms + IPC en la que una acción de grupos parte del array viejo. El resto de ficheros de la
raíz se ignora.

### Resto de escritores: ventana de 1,5 s

Borrar nota, importar, caducidad de temporales, archivo por cambio de origen y `agent.md` siguen con
`markInternalWrite` / `recentInternalWrites`: una escritura externa del mismo fichero dentro de esa ventana
se pierde. `agent.md` solo con su propia marca (un guardado de la nota no la oculta).

### Carpetas de nota y Linux

Debounce por carpeta → `notes-updated` con la ruta de la carpeta (o sin ruta si desapareció). En Linux no
hay `fs.watch` recursivo: watcher de la raíz + uno por carpeta. Las escrituras atómicas tmp+rename llegan con
el nombre real en el `rename` final.

### Subida de lo que cambió otro proceso

Un cambio externo de un `.md` de una carpeta de nota alimenta `noteExternalChange` (`main.ts`), que lo sube
con el sync activo si difiere de su base y ningún comando del CLI lo está enviando:
`.agents/context/sync/edge-cases.md` § "Catch-up en vivo de cambios externos".

### Escribir el metadato antes de otros awaits

Las acciones de `groupsStore` escriben `groups.json`/`folders.json` justo tras el `set` del store.
`deleteGroup`/`deleteFolder` lo hacen antes de desagrupar sus notas (como `group delete` del CLI): una
recarga entre medias releería el fichero viejo y resucitaría el grupo. Si falla a medias, los ids huérfanos
salen como sin grupo. Carrera residual sin proteger: un `loadGroups()` ya en vuelo puede devolver al store la
lista vieja tras el `set`.

### Notas vinculadas

Los archivos externos vinculados no pasan por este watcher (viven fuera del dir de notas):
`electron/linkedNotes.ts` vigila la carpeta padre de cada uno (`.agents/context/notes/linked.md`
§ "Cambios externos y eco").
