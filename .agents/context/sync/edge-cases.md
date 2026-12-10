# Sync: catch-up en vivo, notas solo-locales y casos límite

- [Catch-up en vivo de cambios externos (el CLI con la app abierta)](#catch-up-en-vivo-de-cambios-externos-el-cli-con-la-app-abierta)
- [Notas solo-locales (`localOnly: true`) — nunca se sincronizan](#notas-solo-locales-localonly-true--nunca-se-sincronizan)
- [Versiones propias (falso conflicto del 2026-11-24)](#versiones-propias-falso-conflicto-del-2026-11-24)
- [Lado renderer: un pull con la nota abierta](#lado-renderer-un-pull-con-la-nota-abierta)

## Catch-up en vivo de cambios externos (el CLI con la app abierta)

Ficheros de una carpeta de nota que **otro proceso** cambia en disco mientras la app corre — el CLI
`noteflow` (con o sin sync propio): `task start` escribe `🤖id:running` en una sección, `task report`
escribe `agent.md`, `add`/`edit`…; un editor externo —. El watcher del dir de notas (`startNotesWatcher`, `main.ts`) solo recarga los
renderers; la subida la hace el catch-up en vivo. Lógica pura en `electron/liveCatchUpLogic.ts` (tests:
`tests/electron/liveCatchUp.test.ts`); E/S en `main.ts` (`noteExternalChange` / `runLiveCatchUp`) y en
cada backend (`planLiveCatchUp` de `cloudSync.ts` / `githubSync.ts`, expuesto en `SyncProvider`).

- **Qué entra:** cada evento del watcher que **no** es escritura propia (en una carpeta de nota, fichero
  cuyo contenido no es el que escribió la app — `settleNoteDirEvents`; el resto, `recentInternalWrites`) sobre un
  `.md` directo de una carpeta de nota (`liveCatchUpTarget`: `note.md`, secciones, `agent.md`; nunca los
  json de la raíz, temporales de escrituras atómicas ni subcarpetas), y solo con el backend activo
  conectado. Se acumulan las rutas por carpeta y, a los `LIVE_CATCH_UP_DELAY_MS` (4 s) del **último**
  evento de esa carpeta, se evalúa una vez (una ráfaga del CLI = una pasada).
- **Qué sube** (`selectLiveCatchUpFiles`): solo los ficheros que el watcher **vio cambiar**, leídos de
  disco en ese momento. Con base (Cloud: `bases[rel].hash` vía `hashForBase`; GitHub: el sha cacheado vía
  `gitBlobSha`) solo si difieren de ella — un fichero igual a su base es el eco de un pull o algo ya
  sincronizado. **Sin base** (sección o `agent.md` recién creados, nota creada por el CLI) sube siempre,
  como un guardado de la app de un fichero nuevo: **sin** la compuerta de carpeta del catch-up post-pull
  (`updated` > `lastSync`), porque escribir `agent.md` no toca `note.md` y cada subida de la sesión mueve
  `lastSync` — la compuerta retendría justo lo que esto quiere subir. Un fichero que no se vio cambiar no
  entra aunque difiera de su base (eso es del journal o del pull: una op `stale`, una fusión pendiente).
- **Cómo sube:** por el `schedulePush` **guardado** del backend activo (con el indicador de
  `pendingPushFiles`): journal, debounce de 5 s, puerta de push, `localOnly`, puerta de origen y subida
  condicionada — no hay camino propio. Cloud con la puerta cerrada lo apunta en el journal (lo drena el
  primer pull). `planLiveCatchUp` devuelve `skip` si el backend está apagado, la elección de origen está
  pendiente, la nota ya no existe o es `localOnly`; en GitHub también con Cloud activo (el espejo pausado
  se pone al día en sus pulls). **GitHub con la puerta cerrada** (`githubLiveCatchUpGate`): su
  `schedulePush` guardado descarta la subida, y el catch-up del pull que abre la puerta solo toma un
  fichero sin base si el `updated` de `note.md` es posterior a `lastSync` — un cambio que solo toca
  `agent.md` no subiría nunca. Por eso, con el primer pull aún `pending`, la pasada devuelve **`retry`**
  y espera a que aterrice; con `failed` (sin red, token malo… hasta el siguiente pull, minutos después)
  devuelve `skip` en vez de sondear. Los aplazamientos (`retry` por pull en curso o primer pull pendiente,
  y el rearme por escritura propia) están acotados: tras `LIVE_CATCH_UP_MAX_RETRIES` (150, ~10 min) se
  descarta el conjunto de cambios de la carpeta; un cambio externo nuevo reinicia la cuenta.
- **Pulls:** los ficheros que escribe un pull de la app **no** van marcados como internos, así que el
  watcher los ve como externos. Mientras corre un pull (`pullsInFlight`, contador en el `pullNotes` de
  cada backend) la pasada devuelve `retry` y se rearma; al terminar, el pull ya registró sus bases y esos
  ficheros salen iguales a su base (no suben).
- **Guardados de la propia app:** si la app escribió esa carpeta en el último 1,5 s
  (`recentInternalWrites.has(dir)` o, para los guardados de nota, `ownNoteWrites.wroteDirWithin(dir,
  OWN_WRITE_SETTLE_MS)`), la pasada se rearma en vez de correr. No hace falta más: lo que se
  sube se lee de disco al disparar, y un `schedulePush` sobre una ruta con timer vivo lo **reemplaza** con
  el contenido de disco (lo último escrito gana; las subidas de un fichero van en serie y la segunda va
  contra la base que dejó la primera). Un editor con cambios aún no guardados no es asunto de main: su
  guardado posterior se sube por el camino normal.
- **Comandos del CLI en curso:** si alguno de los ficheros elegidos lo está enviando ahora mismo un comando
  del CLI (sus marcas `<carpeta>.<token>.sending` junto a los locks, `cliSending` de `diskBases.ts`), la
  pasada devuelve `retry`: va después de él. Ya **no** se salta el catch-up cuando el CLI sincroniza por su
  cuenta (`cliSyncsBackend`, retirado con la base única): app y CLI comparten las bases, así que lo que el
  CLI ya subió es igual a su base y no sube otra vez, y lo que no pudo subir (sin red, su puerta de origen
  cerrada, un CLI sin sync) lo sube la app — una sola vez, condicionado, sin bloque ⚠️. Lo que el CLI dejó
  en su diario lo sube además el drenaje de cada ciclo (`.agents/context/sync.md` § "El diario de pendientes"), sin depender del
  watcher: con la app cerrada cuando falló el comando, en Linux con una nota nueva, tras el tope de reintentos
  o con un `note.md` que solo cambió de fecha.
- **Límites:** (1) los **borrados** hechos por otro proceso (una sección borrada, `agent.md` quitado) no
  se propagan en vivo — la reescritura de `note.md` sí sube, y el borrado lo hace entonces la regla «borrar
  primero» (`.agents/context/sync.md` § "La edición gana al borrado"). (2) Los **json de la raíz** escritos por otro proceso no entran
  aquí: recargan (`groups-updated`) y, si siguen distintos de su base, los sube el siguiente pull de la app;
  los comandos `group …`/`folder …` del CLI ya suben solos. (3) Los guardados de nota no ciegan la carpeta
  (el watcher compara contenido; ver `.agents/context/desktop/navigation.md` § "fs.watch de cambios externos"), pero un cambio externo
  dentro de la ventana de 1,5 s de los otros escritores de la app (borrar, importar, archivar, `agent.md`
  propio) se ignora (ni recarga ni sube); sube en el siguiente cambio externo o en el catch-up del próximo
  arranque. (4) El latido local de `noteflow run` (cada 5 min solo `lastSignal` en `agent.md`,
  `.agents/context/cli/core.md` § CLI) es un cambio externo más: la app lo sube, así que `agent.md` sube cada ~5 min en vez
  de cada 10 mientras corre un agente. (5) **Linux:** no hay `fs.watch` recursivo; el watcher de una
  carpeta de nota recién creada (p. ej. por el CLI) se monta ~200 ms después del evento de la raíz
  (`refreshDirWatchers` en `main.ts`), así que las primeras escrituras de esa nota nueva pueden escaparse
  del catch-up en vivo: suben en el siguiente arranque de la app o con el siguiente guardado/cambio externo
  de la nota. (6) Cloud contra un servidor **sin la migración 0014** (filas sin `seq` ⇒ el pull no registra
  base): cada fichero que baja un pull sale "sin base" en el watcher y se vuelve a subir una vez.

## Notas solo-locales (`localOnly: true`) — nunca se sincronizan

Una nota cuyo `note.md` lleva `localOnly: true` (clave de primer nivel; ver `note-format.md`) **no sale
nunca de este dispositivo**. Hoy solo la tiene la **nota de bienvenida** de la primera ejecución
(`electron/welcomeNote.ts`, ver `architecture.md` § "Modelo de almacenamiento", `welcomeNoteSeeded`): si el usuario instala en un
segundo equipo que ya sincroniza con su cuenta o su repo, esa nota no aparece en los demás ni en el remoto.
Sigue siendo local **aunque se edite** (los tres espejos del formato conservan la clave); no hay UI para
"convertirla en normal" — el propio texto de la nota lo explica y basta con copiar lo que interese a otra.

La marca vive **en la nota** (sobrevive reinicios y la ve el CLI). Módulo `electron/localOnlyNotes.ts`
(testeado en `tests/electron/localOnlyNotes.test.ts`): `isLocalOnlyNoteMd` (puro, solo mira el
frontmatter; solo cuenta el booleano **sin comillas** `true`/`True`/`TRUE`, igual que los parsers, que
descartan `"true"` como string), `isLocalOnlyDir`/`isLocalOnlySyncPath` (leen el ancla) y
`listSyncedNoteDirs` = `listNoteDirs` menos las solo-locales. **Borrados:** cuando llega el `scheduleDeleteDir` la carpeta ya no
existe en disco (`applyNoteDelete` la borra antes), así que `isLocalOnlyDir` **recuerda en memoria** cada
carpeta que vio con la marca y responde por ella; `main.ts` la ceba al arrancar
(`primeLocalOnlyDirs(NOTES_DIR)`, justo tras crear la de bienvenida y antes de cualquier código de sync).

Dónde se aplica la exclusión (sin journal, sin request, `onComplete` inmediato):
- **GitHub (`githubSync.ts`):** `schedulePush`, `pushPathsNow` (salta esas rutas), `scheduleDelete`,
  `scheduleDeleteDir`; `listLocalSyncPaths` usa `listSyncedNoteDirs` (→ `pushAllNotes`, migración remota
  v2 y **espejo** `mirrorToGitHub`); el catch-up del pull (`flushPendingLocalChanges`) y la **regla de
  borrado del pull** comprueban `isLocalOnlyNoteMd` sobre el ancla que **ya leen** (sin I/O extra; en la
  regla, solo para las carpetas ausentes del remoto). Sin esto la regla la borraría: está ausente del
  repo por diseño y su `updated` acaba siendo `<= lastSync`. Cubierto e2e contra un GitHub simulado en
  `tests/electron/localOnlySync.test.ts`.
- **Cloud (`cloudSync.ts`):** `schedulePush` (tampoco se journala con la puerta cerrada), `pushPathsNow`,
  `scheduleDelete`, `scheduleDeleteDir` y el catch-up `flushPendingLocalChanges` (primera subida de todo
  el corpus; mismo chequeo sobre el ancla ya leída). El pull no toca carpetas que el servidor no tiene,
  así que no necesita nada más. Test: `tests/electron/localOnlyCloud.test.ts`.
- **Metadatos de raíz** (sí se sincronizan): `note-order.json` puede llevar el **id** de la nota de
  bienvenida si el usuario la reordena, y `section-colors.json` los **nombres** de sus secciones si les
  pone color. En los demás dispositivos son referencias colgantes inofensivas (un id de orden sin nota se
  ignora; un color por nombre solo se aplica a secciones que se llamen así).
- **`main.ts`** no filtra nada: todo pasa por esas funciones (escrituras del editor, imports, tools del
  chat con push durable, borrados, caducidad de temporales).
- **CLI (`cli/noteflow.js`, desde 2.12.0):** espejo `isLocalOnlyNoteMd`/`isLocalOnlyNoteDir`;
  `syncPushNoteFiles` no sube nada de esas notas (imprime `Local-only note — not synced` si hay backend),
  `push` (GitHub) y `cloud push` las excluyen (`listSyncedNoteDirs`), `delete` y `section delete` no
  borran en remoto, y el aviso del `pull` de GitHub "N local notes are not on GitHub" no las cuenta (si
  no, `lastSync` no avanzaría nunca). ⚠️ Un CLI **anterior a 2.12.0** sí la subiría con `noteflow push`.
- **IA:** sin excepción — se indexa y la ve el chat como cualquier nota (es contenido del usuario en
  cuanto la edita, y el agente puede usarla para responder "¿cómo hago…?"). Con la IA desactivada por
  defecto, en la primera ejecución no se indexa nada.

> **Notas vinculadas ≠ solo-locales.** Una nota vinculada (un archivo de texto externo editado en su sitio, ver
> `.agents/context/notes/linked.md` § "Notas vinculadas") tampoco se sincroniza nunca, pero por otra vía: **no está en el dir de
> notas** (archivo del usuario + registro en `userData/linked-notes.json`), así que ningún camino de sync,
> export, import, CLI ni el watcher del dir de notas la ve, sin flags ni filtros (su grupo/carpeta también
> van en el registro local). Ni siquiera su **id** sale: `note-order:set` quita los ids `lnk:…` de
> `note-order.json` y guarda su posición en el orden local del registro (`note-order:get` lo recombina), y
> los que una build previa llegara a escribir se limpian del fichero al leerlo.

## Versiones propias (falso conflicto del 2026-11-24)

Un bloque ⚠️ entre dos guardados seguidos del **mismo** equipo: la app fusionó con una base anterior a una
versión suya que el remoto ya tenía. Tres vías reproducidas con el GitHub simulado
(`githubConditionalSync.test.ts`): (1) **otro proceso del equipo** (un comando del CLI) sube un guardado de
la app antes que ella; (2) **respuesta perdida** (reset, timeout, 5xx, JSON ilegible o cortado) de una
subida que el remoto sí confirmó; (3) **lectura desfasada**: el árbol o la Contents API aún devuelven el blob
que un PUT propio reemplazó.

Desde la etapa 7 las tres se resuelven sin listas en memoria (se retiraron `ownVersions`/`adoptOwnVersion`,
`scheduledSaves`, `unconfirmedUploads`):
- **(1)** ya no puede pasar: app y CLI tienen **la misma base** (el almacén compartido) y el CLI solo sube lo
  que su comando escribió; lo que la app tiene en su debounce no es del comando.
- **(2)** el registro persistente **`sent`** del almacén (`.agents/context/sync.md` § "Modelo del sync"): una versión que este disco
  envió sin ver la respuesta, encontrada en el remoto, es la base sin fusión — también tras reiniciar la
  app o con el proceso del CLI muerto. Con la reversión A → B → A la app exige además la ventana de fechas
  del commit; en Cloud la identidad es hash **y** `updated_at` de la fila.
- **(3)** `replacedShas` (GitHub, 60 s): lo que había antes de cada PUT propio de la ruta, o que no existía;
  una carpeta cuyo árbol o lecturas lo traen se aplaza, no se poda la base de un fichero recién creado y la
  regla de borrado no toca una nota recién subida que el listado no trae. Una reversión o un borrado real de
  otro dispositivo solo se retrasa hasta 60 s.

`githubRequestWithMeta` escucha también `error` en la respuesta: una conexión cortada a mitad de cuerpo
dejaba la petición, y con ella la cola de mutaciones, sin resolver nunca.

Sin cubrir: los mismos bytes de otro dispositivo dentro de la ventana (o, en Cloud, con el mismo
`updated_at`) se toman por propios; una versión enviada cuyo registro no llegó a guardarse (el proceso murió
entre enviar y apuntar, un CLI anterior a 2.27.0) es indistinguible del cambio de otro dispositivo: se
fusiona (se conservan todas las líneas, a lo sumo un bloque ⚠️).

## Lado renderer: un pull con la nota abierta

Un pull (GitHub o Cloud) escribe el disco y emite `notes-updated` → `loadNotes()`/`syncNote()` en
cada ventana. Dos invariantes del renderer (detalle en `patterns.md`, "Sync entre ventanas" y "Sync
de contenido externo en los editores"):

- **El store nunca retrocede por una recarga:** `loadNotes` conserva la copia en memoria de toda nota
  escrita localmente mientras leía/descifraba y luego le hace `syncNote`
  (`keepNotesChangedDuringLoad`, `src/lib/reloadGuard.ts`) — igual que `syncNote` con su snapshot.
- **Un editor enfocado aplica o fusiona el contenido remoto** (outbox de ecos,
  `src/lib/externalContentSync.ts`): antes lo saltaba y la siguiente pulsación subía el texto viejo
  encima del remoto a todos los dispositivos (bug B1). Desde la etapa 6 la fusión es la misma de los
  motores (`src/lib/contentMerge.ts` → `mergeSectionText`, por ítems; se retiró el `merge3` por líneas del
  renderer): un choque real deja marcas ⚠️ («version that was being edited» / «version already saved»,
  `editor.conflictMarkers`), nunca dos líneas seguidas sin aviso. En el editor rico la fusión se hace en
  la forma del editor (`mergeInEditorForm`) y el documento se reemplaza conservando el caret
  (`src/components/Editor/externalDoc.ts`).
- **Una nota cifrada no se guarda encima de lo bajado:** su escritura va condicionada al `note.md` del
  que salió la copia del store (`expectNoteMd`); si un pull lo cambió entretanto, la edición se rebasa
  sobre la versión del disco en vez de pisarla (`.agents/context/desktop/navigation.md` § "Guardado cifrado condicionado"). Vale
  igual para GitHub y Cloud: la carrera está en el renderer. La regla de copia de conflicto de las notas
  cifradas no cambia: sigue aplicándose cuando el guardado local llegó al disco **antes** del pull.
  Las notas sin cifrar van condicionadas por fichero (`expectFiles`; `patterns.md` § "Guardado
  condicionado de notas sin cifrar"): un pull que aterriza justo antes de un guardado se rebasa igual.
