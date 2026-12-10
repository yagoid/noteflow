# Sync: interfaz `SyncProvider`

## Interfaz `SyncProvider` (`electron/syncProvider.ts`) — fase 4.2, tramo 2

`main.ts` **no llama a `githubSync` en duro** en el flujo de escritura de notas: enruta por
`getActiveSyncProvider()`, que devuelve el backend activo — **NoteFlow Cloud si
`settings.cloudSync.enabled` (prioridad), GitHub en caso contrario**. Son **mutuamente
excluyentes**: esta función es la única fuente de verdad (el tick del autosync de GitHub se salta
si Cloud está habilitado), y la página Settings → Sync lo comunica visualmente (vista general del
backend activo; con Cloud activo, GitHub conectado sale en "Other providers" con badge "Paused" y
el mapa lo dibuja como espejo en pausa, y GitHub sin conectar sale como "Not connected" con acceso a
un detalle solo informativo — ver `.agents/context/cloud/overview.md` § 4 "Settings UI").
⚠️ Exclusión mutua = **enrutado**, no "GitHub no escribe nunca": con Cloud activo **`sync:pull` se
rechaza** en `main.ts` (`{…SyncPullResult vacío, error: 'cloud-enabled'}`) y el botón "Sincronizar
ahora" de Settings → Sync solo lo ofrece la tarjeta del backend activo (con Cloud activo, GitHub es una
fila "Paused" con "Mirror to GitHub" + "Disconnect"): un pull del repo pausado podía resucitar notas
borradas bajo Cloud. Todos los demás pulls de GitHub ya se saltan con Cloud activo (tick del autosync,
arranque, `sync:pull-active`) — **excepto** el pull inicial de `initiateDeviceFlow` al conectar
GitHub (pendiente de decidir en main; la UI no ofrece conectar GitHub con Cloud activo: desde la vista
general de Cloud, GitHub sin conectar solo abre un detalle informativo — `GitHubSetup` con
`cloudEnabled` — sin formulario ni botón de conectar, que pide apagar Cloud primero). La única forma de refrescar el repo con Cloud activo es **"Espejar en
GitHub"** (`mirrorToGitHub`, abajo), que lo deja exacto.

**Cerrar sesión de la cuenta NoteFlow apaga Cloud** (`enabled = false` vía `disableCloudSync()`,
que conserva `lastSync`/`pullSeq`/journal) → se **libera la exclusión mutua** y GitHub Sync
vuelve a sincronizar solo en su siguiente tick si estaba conectado. Sin ese apagado la app se
quedaba sin ningún backend activo (Cloud sin sesión no puede sincronizar y GitHub seguía "Paused").
Lo mismo cuando la app **confirma** (fetch fresco de entitlements) que la suscripción Cloud caducó con
la sesión iniciada: mismo `disableCloudSync()`, journal conservado. Lógica pura de la transición:
`electron/accountTransition.ts` (ver `.agents/context/cloud/overview.md` § 4 "Cerrar sesión" y § 3 "Auto-activación…"
punto 3).

Superficie (extraída de lo que `main.ts` consumía de `githubSync.ts`; ambos adapters son finos y
delegan 1:1 sin cambiar comportamiento): `isConnected()`, `schedulePush(relPath, content,
onStart?, onComplete?)`, `pushPathsNow(notesDir, relPaths)`, `scheduleDelete(relPath)`,
`scheduleDeleteDir(dir)`, `pullNotes(notesDir)` (mismo shape de resultado en ambos),
`retrySyncJournal(notesDir)`, `hasPendingRemoteMutations()`. Lo específico de cada backend
(Device Flow, migración remota v2, claves E2EE/unlock) queda FUERA de la interfaz — sus IPC
propios llaman a los módulos directamente.

**Botón de sync de la titlebar** (`TitleBar.tsx`): NO está cableado a GitHub. Consume (vía el hook
`src/components/useActiveSyncStatus.ts`, que comparte con la tarjeta de estado de Ajustes → Sync)
`sync:get-active-status` (helper `getActiveSyncStatus()` en `syncProvider.ts`, espejo de
`getActiveSyncProvider()`) → status normalizado y etiquetado con `backend` (`'github'|'cloud'|'none'`),
y su sync manual va por `sync:pull-active` (Cloud si `enabled`, GitHub si no). **El sync manual no es
solo un pull: también drena el journal** (lo pendiente de subir/borrar, p. ej. pushes que fallaron sin
red). Cloud (`cloudManualSync`, también `cloud:pull` = "Sync now" del panel) corre el **mismo ciclo**
que el auto-sync (`runCloudSyncCycleOnce` vía el runner single-flight, ver `.agents/context/cloud/overview.md` § 4 "Orden
del ciclo"); GitHub (`githubManualPull`, también `sync:pull`) drena el journal y luego hace pull, como el
tick. Antes el manual solo hacía pull: el journal esperaba al tick de 5 min y el pull OK limpiaba
`syncError`, así que la UI decía "Synced" con subidas pendientes (QA 2026-11-11). El botón se muestra
cuando CUALQUIER backend está `active` (antes solo con GitHub conectado → un usuario solo-Cloud se
quedaba sin sync manual) y se suscribe a `sync:status-changed`, `cloud:status-changed`,
`notes-updated` y `sync:push-state` (refresca en **cada** cambio de push-state, no solo en `idle`,
para que el contador de pendientes vaya al día; el paso a `idle` se aplica **junto con** el status
re-leído — bajar `pushing` antes mostraría un instante el status anterior, cuyo journal aún cuenta la
subida/borrado recién aterrizado, como "Not uploaded"; un `pushStateRef` evita pisar un `pushing` llegado
entretanto). La línea de identidad del pie del sidebar
(`stores/identityStore.ts`) también lee `sync:get-active-status`, pero solo `backend` + nombre del repo,
y solo refresca con `sync-auth-complete`, `sync:status-changed` y `cloud:status-changed` (por eso
`sync:disconnect` emite `sync:status-changed`). El botón y su **tarjeta de estado al hover** viven
en `SyncStatusButton.tsx` (sin `title` nativo; `aria-label` con resumen); la prioridad del estado
mostrado (syncing → **choice** (elección de origen pendiente, ver "Origen del dir de notas") → uploading → locked → blocked → error → pending → **unsynced** → synced) es lógica
pura en `src/lib/syncStatus.ts` (testeada). Además de lo normalizado, el status lleva `pendingUploads`
(`pendingPushFiles` + `pendingRemoteDeletes` de `main.ts`, que se lo pasa a
`getActiveSyncStatus(pendingUploads)`: subidas y borrados **en vuelo** — las ediciones aún dentro del
debounce de 5 s no cuentan),
`pendingChanges` (entradas del **journal** del backend activo — subidas/borrados fallidos, `stale` o en
vuelo — menos los ficheros con timer de debounce vivo: `countPendingChanges` de `syncState.ts`, vía
`CloudSyncStatus.pendingChanges` / `githubSync.getPendingChangeCount()`; sobrevive a un push fallido y a
un pull OK que limpia `syncError` → estado **`unsynced`** "Not uploaded", icono `CloudUpload` ámbar, en
vez de "Synced"; la fila *Pending uploads* de la tarjeta muestra `max(pendingChanges, pendingUploads)`),
`autoSyncIntervalMs` (GitHub: el intervalo **vigente** del bucle, `githubAutoSyncDelayMs(foco)` de
`githubAutoPull.ts` — 15 s con una ventana enfocada, que es lo que se ve al leer la tarjeta, 5 min si
no; Cloud: `CLOUD_AUTO_SYNC_INTERVAL_MS` en `cloudSync.ts`; la UI lo formatea con `autoSyncCadence`
de `src/lib/syncOverview.ts`: segundos por debajo del minuto, si no minutos), en Cloud `cloud.realtimeConnected` (sin
evento propio: se lee al refrescar; la tarjeta re-lee el status al abrirse y cada 30 s) y
`history` (abajo). La acción del clic (sync / reintentar / desbloquear) va en el `aria-label`
del botón; la tarjeta ya no la muestra.
**Aviso de copias de conflicto:** `ActiveSyncStatus.conflictCopies` (`{count, titles, at}`, de nivel
superior — no dentro de `cloud`) lleva el aviso del backend **activo**, sea Cloud
(`CloudSyncStatus.conflictCopies`) o GitHub (`SyncStatus.conflictCopies` de `githubSync.ts`): punto
ámbar en el botón + bloque con los títulos y *Dismiss* en la tarjeta, igual para los dos. En el mismo
bloque van `conflictMerges` (notas fusionadas con marcas ⚠️) y, desde 2026-11, **`unencryptedCopies`**:
la edición que otro dispositivo hizo en claro a una nota que se cifró aquí se guarda como nota aparte
**sin cifrar** («<título> (unencrypted copy …)» / «copia sin cifrar», `sync.unencryptedCopy` de
`electron/i18n.ts`), y el aviso lo dice ("… That copy is NOT encrypted"; ver "La edición gana al
borrado" → cifrar). *Dismiss* llama a `sync:dismiss-conflict-copies`, que limpia los tres avisos de
**ambos** backends. El tipo y el lado disco de la copia son compartidos (`electron/conflictCopy.ts`).
**Historial de actividad (`history`, mini gráfica de barras de la tarjeta):** buffer circular
**solo en memoria** (no se persiste; vacío en cada arranque) de hasta 24 `{at, files, ok}`, uno
**por backend** (`getSyncHistory()` en `githubSync.ts`/`cloudSync.ts`; el status lleva el del
backend activo, así que un pull manual de GitHub con Cloud activo no ensucia la gráfica de Cloud).
Lógica pura en `electron/syncHistory.ts` (testeada); alturas de las barras en `src/lib/syncStatus.ts`.
⚠️ **Cobertura:** con el latido del pull completo, al menos cada 5 min (cada pull registra una entrada,
aunque mueva 0 ficheros; los ticks de GitHub que se cortan en la comprobación del HEAD no registran
nada), 24 entradas cubren solo **~las últimas 2 h**. Por eso **"X files today" no suma el
ring**: el mismo registro lleva un **total acumulado del día** (`{day: 'YYYY-MM-DD' local, files}`,
se reinicia al cambiar la fecha local; leído en otro día devuelve 0), expuesto como `filesToday`
en el status (`getSyncFilesToday()`). Es "hoy en esta sesión": tampoco se persiste.
- **Qué cuenta `files`:** subidas = mutaciones remotas que **llegaron de verdad** — GitHub: 1 por
  PUT/DELETE en los wrappers serializados `upsertRemoteFile`/`removeRemoteFile` (un PUT saltado
  por contenido idéntico o un DELETE de algo ya borrado cuentan 0; `upsertRemoteFileNow`/
  `removeRemoteFileNow` devuelven si escribieron); Cloud: 1 por fila en `pushSingleFile`, N filas
  tombstoneadas en `removeRemotePaths`/`deleteRemoteDirNow` (vía `trackActivity`). Bajadas = al
  final de `pullNotes`, ficheros que el pull **cambió en disco** (escritos o borrados, metadatos
  incluidos). Al estar en los primitivos cubre todos los caminos (push debounced, `pushPathsNow`,
  journal retry, catch-up del pull, espejo, borrados).
- **`ok`:** una mutación que lanza registra `ok: false` con 0 ficheros; un pull con `errors` (o
  sin token/claves) también.
- **Sin entradas espurias:** las operaciones que caen en el **mismo minuto de reloj** (bucket fijo
  de `SYNC_HISTORY_BUCKET_MS`, no ventana deslizante) se **funden** en una entrada (ficheros
  sumados, `ok` = AND, `at` = la última). Así un guardado (≥2 PUTs), las ráfagas del push con
  debounce mientras se escribe o un pull + su catch-up dan **una barra por minuto**; un pull sin
  cambios (el pull completo de cada 5 min) deja un "stub" de 0 ficheros = el latido.
El indicador "pushing" (`sync:push-state`) vale para **ambos** backends: `applyNoteWrite` en
`main.ts` engancha los callbacks `onStart/onComplete` de `schedulePush` del proveedor activo (y el
push durable de las tools del chat) a `pendingPushFiles`. Los **borrados remotos** (nota borrada —
`applyNoteDelete`, también desde las tools del chat —, nota temporal expirada, sección eliminada en
`applyNoteWrite`) pasan por `scheduleRemoteDelete` de `main.ts`, que los marca en vuelo en
`pendingRemoteDeletes` (`trackInFlight` de `syncCycle.ts`, puro y testeado) mientras el backend está
conectado: `scheduleDelete`/`scheduleDeleteDir` journalan el op **síncronamente**, así que sin esto el
refresco del renderer tras `notes-updated` veía una entrada de journal sin timer → "Not uploaded", y
nada re-leía el status cuando el borrado aterrizaba (los backends no emiten status al terminar un
delete) → ámbar pegado hasta el siguiente evento. Así el borrado se ve como "uploading" y al asentarse
(OK o fallo) el `sync:push-state` idle re-lee el status (synced, o el error y su entrada de journal).
Set aparte de `pendingPushFiles` para que un delete que termina no borre la subida en vuelo de la
misma ruta.
`sync:pull` (GitHub puro) se mantiene intacto para Settings → Sync.

**Cloud Sync** (`electron/cloudSync.ts`, mismo modelo que GitHub pero contra Supabase con E2EE,
tombstones en vez de borrado por ausencia, sin cola de mutaciones y con pull incremental por `seq`, un
número de cambio que asigna el servidor — migración 0008; ya no por `updated_at`, que es la hora de
edición): detalle del motor en `.agents/context/cloud/overview.md` § 4. Las **bases** de los dos backends (de qué versión
del remoto desciende cada fichero del disco), la **fusión** de un fichero cambiado en los dos lados, la
regla de los **borrados** y la coordinación con el CLI son comunes y están en "Modelo del sync: una base
por disco, fusión por ítems" (abajo). Su diario reutiliza las transiciones puras de `syncState.ts` en un
fichero PROPIO (`userData/cloud-sync-state.json`) — nunca el `sync-state.json` de GitHub.
📌 **Borrados de Cloud:** el listado que usa borrar una nota entera pagina por keyset sobre `seq`
(antes un GET capado a 1.000 filas dejaba la nota sin tombstone y el `deleteDir` se daba por hecho).
La lápida de un `note.md` borra la carpeta local **solo si todos sus ficheros siguen en su base**
(`tombstonedDirState` = `at-base`), bajo el lock de la nota y comprobando que nada cambió desde la
decisión. Si algo de la carpeta es solo de aquí (apuntado en el journal o no: el CLI, la app cerrada) o
alguna sección se escribió allí después de la lápida, **la nota vuelve entera**: se sube encima de sus
lápidas. Si todas sus subidas pendientes son `stale` y el `updated` local no es posterior al borrado
(`planAnchorTombstone` → `lost`), se borra en local guardando antes una copia de conflicto. Detalle en
`.agents/context/cloud/overview.md` § 4 "Deletes = tombstones".
📌 **Integridad del pull incremental de Cloud:** `pullNotes` avanza el watermark con
`nextPullSeq(s.pullSeq, rows)` (`cloudSyncLogic.ts`) = máxima `seq` de **todas** las filas de la
consulta incremental. Las filas que **fallan al aplicarse** (error de disco en su carpeta o en un json
de metadatos), **no descifran** o se **aplazan** (carpeta con el lock de nota ocupado, almacén de bases
ilegible en ese momento, un JSON de raíz que espera a que se reconstruyan sus bases) no se pierden:
entran en el **retry set** `settings.cloudSync.pullRetry` (path_key → `{relPath?, attempts}`), escrito
en el **mismo** `patchSettings` que avanza `pullSeq`, y cada pull las vuelve a pedir por `path_key` y las
mezcla en su lote (`mergeRetryRows`/`nextPullRetry`, puros). Las indescifrables se abandonan tras 5
intentos y las que fallan al aplicarse tras 50 (error local permanente); las de ruta insegura nunca se
reintentan. Mientras el retry set no esté vacío el estado de Cloud muestra un error ("Some remote
changes could not be applied…") aunque un push posterior limpie `syncError`, y el espejo a GitHub se
bloquea (`hasPendingPullRetries`). Detalle en `.agents/context/cloud/overview.md` § 4 "Pull incremental".
📌 **Subidas condicionadas de Cloud (migraciones 0014 y 0011):** las filas de nota **y los JSON de raíz**
(desde P1) se suben por la RPC `cloud_upsert_file_v2`, que rechaza ("stale") la subida si la fila del
servidor ya no está en la `seq` base del fichero. Sin base, un JSON de raíz o un `agent.md` suben con
`p_base_seq = 0` («que no haya ninguno»: si lo hay, `stale`, y el pull los fusiona); una sección o un
`note.md` sin base, con la regla de `updated_at` de la 0011. Servidor sin la 0014 → `cloud_upsert_file`
el resto de la sesión. El ciclo de Cloud hace **pull (y emite su resultado) antes de drenar el
journal**, y el pull **fusiona por fichero**: lo que cambió un solo lado se toma de ese lado y un fichero
cambiado en los dos se fusiona (secciones por ítems, `note.md` por campos, JSON de raíz por entradas).
Las subidas de **un mismo fichero van en serie** y el pull reconoce como propias las versiones que este
disco mandó sin ver la respuesta (registro `sent`): nunca se fusionan contra un guardado local posterior.
📌 **Copias de conflicto (los dos backends):** con base, nada que cambien los dos lados acaba en nota
aparte: se fusiona dentro de la nota, y solo el mismo texto escrito distinto en los dos lados queda entre
marcas ⚠️ (aviso `conflictMerges`). La copia («<título> (conflict copy fecha)», nota nueva con la versión
local) queda para lo que no se puede fusionar: una nota **cifrada** cambiada en los dos lados (o cifrada
allí mientras aquí se escribía en claro: la copia lleva lo de aquí; `.agents/context/sync.md` § "La edición gana al borrado" → 7), un
`note.md` ilegible o ausente en un lado (`whole`), un fichero local ilegible, una fusión que lanza (red de
seguridad) y, en Cloud, las carpetas **sin base de ancla** (camino
histórico: el ancla remota más nueva gana la carpeta y una edición local **apuntada en el journal** que
difiere se guarda antes como copia). Por eso, con Cloud, las ediciones hechas con la **puerta de push
cerrada** se apuntan en el journal (sin subirse) en lugar de descartarse; en GitHub la puerta sigue sin
apuntar nada (allí la detección es la comprobación de tres vías contra las bases). **Ya no** hay copia de
una sección borrada en GitHub y editada aquí: la edición gana y la sección vuelve a listarse (§ "La
edición gana al borrado"). Mismos helpers en los dos backends (`planConflictCopy`/`buildConflictCopy` de
`cloudSyncLogic.ts`, `writeConflictCopy` de `conflictCopy.ts`), misma etiqueta i18n (`sync.conflictCopy`,
inyectada con `setConflictCopyLabel`) y mismo aviso. Residuales de Cloud (Cloud desactivado, formato YAML,
alarmas duplicadas…) en `.agents/context/cloud/overview.md` § 4 "Subidas condicionadas" → "Copias de conflicto".

📌 **Subir lo pendiente antes de una captura del historial (`flushPathForSnapshot`).** Antes de
restaurar una versión, el panel de historial pide guardar en el historial el texto **actual** de la
sección (IPC `cloud:versions-snapshot` → RPC `cloud_snapshot_file`, ver `.agents/context/cloud/overview.md` § 4
"Historial de versiones"). La RPC copia la fila **del servidor**, así que antes
`cloudSync.flushPathForSnapshot(notesDir, relPath)` sube lo que este dispositivo tenga pendiente de
ese fichero. Decide la función pura `planSnapshotFlush` (`cloudSyncLogic.ts`, tests en
`tests/electron/cloudSnapshotFlush.test.ts`), que devuelve:
- `clean`: nada pendiente; la fila del servidor ya es el contenido local.
- `uploaded`: había subida pendiente (timer de debounce armado u `upsert` en el journal) y acaba de
  subirse con `pushPathsNow`.
- `disabled`: Cloud desactivado o sin configurar, o fichero `localOnly`.
- `gated`: la puerta de push sigue cerrada (primer pull sin terminar).
- `stale`: el servidor tiene una versión más nueva que este dispositivo no ha bajado (y no hay edición
  nueva desde que se rechazó).
- `forbidden`: subida rechazada por falta de suscripción.
- `failed`: error de red o servidor (queda en el journal), un borrado pendiente de esa ruta, o una
  subida en vuelo que no terminó en 30 s (si hay una en vuelo, primero la espera).

**La captura nunca fuerza una subida:** reutiliza `pushPathsNow` (journal, marca `stale` y la subida
**condicionada** normal por `cloud_upsert_file_v2`), sin camino propio; solo va forzada si la op del
journal ya lo era. Cualquier salida distinta de `clean`/`uploaded` se traduce en un error de la
captura (`sync-off`, `sync-pending`, `no-subscription`…) y el renderer **no** sustituye en silencio:
ofrece restaurar como sección nueva o sustituir igualmente.

**El CLI** (`cli/noteflow.js`) tiene su propio cliente Cloud headless (`noteflow cloud …`, con
sesión y cursor propios en `settings.cliAccount`/`cliCloud`, y la misma prioridad Cloud > GitHub):
ver `.agents/context/cloud/overview.md` § 4 "Cliente CLI (headless)".

**El CLI con GitHub** (`noteflow login/push/pull`) escribe en `settings.githubSync` — en
Windows es el **mismo `settings.json`** que la app (en Linux/macOS el CLI usa
`~/.config/noteflow` y la app su userData `~/.config/NoteFlow` / `~/Library/Application
Support/NoteFlow`: ficheros distintos, ver `architecture.md` § Modelo de almacenamiento).
Por eso su `lastSync` obedece al mismo invariante que la regla de borrado del pull de la app
("ausente del remoto + `updated <= lastSync` ⇒ borrada"): `lastSync` solo avanza cuando el repo
tiene **todo** lo que hay en disco (`nextGithubLastSync`/`writeGithubLastSync`). En concreto:
- **Origen del dir de notas** (desde CLI 2.14.0; la regla de la app está en § "Origen del dir de
  notas" abajo): el CLI lee y escribe el mismo `settings.syncOrigin` (en Windows, el de la app). Lleva
  un espejo puro de `electron/syncOrigin.ts` (`sameIdentity`, `decideOrigin`, `originScope`,
  `readSyncOrigin`, `getStoredIdentity`, `withSyncOrigin`, `normalizeNotesDir`, `sameNotesDir`,
  `readSettingsStrict`, `hasSyncedLocalNotes`), incluidas las partes aditivas del contrato, que la app
  también implementa (`.agents/context/sync/origin.md` § "Origen del dir de notas"): `stale: true` (origen guardado `stale` + notas
  sincronizables ⇒ preguntar aunque la identidad coincida, con `stale: true` en la decisión; sin notas ⇒
  adoptar con reseteo, `stale-empty`; el CLI **nunca** lo escribe —solo la app, en su "usar solo lo
  remoto"— y toda adopción lo quita), `cloud.email` (etiqueta de los mensajes) y **`notesDir`** (abajo).
  **Paridad CLI ↔ app** (`tests/cli/syncOrigin.test.ts`): las mismas entradas pasan por los dos módulos
  y se comparan las respuestas — rejilla de identidades guardadas (con `stale` / `email` / `notesDir`) ×
  identidad que entra × notas en disco × dir actual/por defecto/plataforma; ajustes válidos y
  malformados; ida y vuelta (lo que adopta uno lo lee el otro sin preguntar ni reescribir; la marca
  `stale` de la app cierra la puerta del CLI y la adopción del CLI la limpia para la app); y las **dos
  puertas del CLI sobre un `settings.json` real** frente a la decisión de la app para ese mismo fichero
  y dir. Diferencias **deliberadas**, fijadas en ese test: (1) `withSyncOrigin` al readoptar la
  **misma** identidad — los dos conservan el `repoId` guardado si la identidad nueva no lo trae (no es
  diferencia: perderlo dejaría el repo comparándose solo por nombre) y ninguno conserva `stale`; el CLI
  conserva además el `email`, el `notesDir` y los campos desconocidos que falten, y la app escribe el
  resto del registro nuevo; (2) la app etiqueta la identidad con su dir
  (`next.notesDir`) y por eso reescribe un registro de la misma identidad **sin** `notesDir` para
  añadírselo, mientras que la puerta del CLI lo deja como está (ambos lo leen como del dir por defecto);
  (3) la regla del dir va **antes** de `decideOrigin` en el CLI (`originPlacement` → `other-dir`) y
  **dentro** en la app (`dirs` → `foreign-dir`): mismo resultado; (4) la siembra de Cloud del CLI conoce
  además su propio dueño (`cliCloud.userId`, y el de la sesión anterior en `cloud login`).
  **Seguridad de estos tests:** los que vacían, archivan o borran en un dir de notas
  (`tests/cli/syncOrigin.test.ts`, `tests/cli/originGate.test.ts`, `tests/electron/syncOriginGithub.test.ts`,
  `tests/electron/syncOriginCloud.test.ts`) derivan ese dir del temporal del test de forma **explícita**
  (`defaultNotesDir(home)`), nunca de `os.homedir()` — el mock del home solo sirve para que el módulo
  bajo prueba vea ese mismo dir como "por defecto" — y pasan por `assertInsideTmp`
  (`tests/helpers/tmpGuard.ts`) antes de cualquier `rmSync`/escritura: si el mock dejara de aplicar, el
  test falla en vez de tocar `~/noteflow-notes`.
  **A qué dir pertenece cada registro (`notesDir`, contrato compartido con la app):** `syncOrigin` vive
  en `settings.json`, que `NOTEFLOW_NOTES_DIR` no aísla, pero describe UN dir. Cada registro
  (`github`/`cloud`) lleva `notesDir` = `path.resolve` del dir con el que se adoptó (sin separador
  final; lo escribe **toda** adopción, también la siembra de Cloud); un registro sin él (anterior a esto)
  es del **dir por defecto** (el de sin `NOTEFLOW_NOTES_DIR`). Comparación `sameNotesDir`: resueltas,
  sin mayúsculas en win32/darwin, exacta en linux, sin `realpath`. Antes de `decideOrigin`
  (`originPlacement`): registro de **otro** dir ⇒ `proceed` **sin** adoptar, sin escribir, sin reseteo y
  sin elección pendiente (`origin merge` → nada que resolver; `origin` dice de qué dir es); **sin**
  registro y dir actual ≠ por defecto ⇒ igual, sin escribir (si no, un override vacío dejaría al dir real
  con un registro "ajeno", sin protección). Así un `NOTEFLOW_NOTES_DIR=<vacío> noteflow pull` ya no adopta
  B con reseteo para que luego el dir real, con las notas de A, suba a B sin preguntar. En la práctica
  solo el dir por defecto tiene registro. Efecto aceptado: con override se siguen compartiendo
  `githubSync`/`cliCloud`/`lastSync` (ya conocido). `withSyncOrigin` conserva las claves
  desconocidas de `syncOrigin` y de settings y, al readoptar la **misma** identidad, los campos extra
  del registro (y un `repoId`/`email` que la identidad nueva no traiga); otra identidad ⇒ registro
  nuevo solo con los campos conocidos.
  **Puerta** = `evaluateGithubOrigin()`, derivada en cada llamada (sin caché: ve lo que la app haya
  cambiado). Identidad = `settings.githubSync` (`owner`/`repo` + `repoId` si está guardado: `login`
  lo toma de la respuesta del `GET /repos/{o}/{r}` que ya hace `ensureRepo`, o del `POST /user/repos`
  si lo crea; push/pull no hacen GET extra). `settings.json` ilegible ⇒ `unreadable` (en la práctica un
  fichero corrupto ya hace que el CLI no vea la conexión — `readSettings` devuelve `{}` y sale `Not
  connected` —, así que cubre la carrera y `origin merge`); `cloudSync.enabled` (la app usa Cloud,
  GitHub es su espejo) ⇒ abierta **sin tocar** `syncOrigin.github`. Las decisiones `proceed` que adoptan
  se escriben ya, con `adoptGithubOrigin` (mismo orden estricto que la app: settings legible →
  `cli-github-state.json` reescrito `{}` con una escritura que propaga errores → **un** read-modify-write
  de settings que quita `lastSync`/`remoteFormatMigratedAt` del `githubSync` **leído del fichero** y fija
  el origen; rechaza si el `githubSync` releído ya no es la conexión evaluada); un fallo ⇒
  `unwritable`, cerrada. **Dónde se comprueba:** `cmdPush` y `cmdMigrate` (exit 1 antes de cualquier
  petición; `migrate` no migra ni en local), `cmdPull` (lanza `Error`, que `pullAfterLogin` captura),
  `syncPushNoteFiles` (no sube; una línea `Not synced to GitHub: … run 'noteflow origin' to resolve`, el
  comando no falla), `cmdDelete` (la puerta se evalúa **antes** de borrar la carpeta: borrar la última
  nota no puede convertir "notas de otro remoto" en "sin notas ⇒ adoptar"; cerrada ⇒ borrado solo local,
  `Not deleted on GitHub`) y `cmdSectionDelete` (no borra en remoto; ya avisó el push). `group/folder
  delete` solo tocan GitHub vía `syncPushNoteFiles`. Con el CLI enrutado a Cloud (`cloudActive()`)
  GitHub no se evalúa.
  **`login`** guarda la conexión y llama a `githubOriginAfterLogin`: con `cloudSync.enabled` adopta el
  repo sin preguntar (y limpia su `stale`, como el Device Flow de la app en ese estado); con el CLI en
  Cloud no evalúa; cerrada ⇒ **sin** pull, explica (`Sync with GitHub is on hold: the notes in <dir>
  come from <prev>, but this CLI is connected to <next>. Nothing was synced.` + opciones) y sale con 0
  (el login sí se hizo); `--merge` adopta y sigue con el pull (con `--no-wait` se guarda, igual que
  `noPull`, como `merge: true` en el grant pendiente `cliGithubLogin` y lo aplica `--finish`). **Resolver:** `noteflow origin merge` (backend activo, mismo enrutado que
  `push/pull`; si `githubSync` no tiene `repoId` lo pide antes con `GET /repos/{o}/{r}` — como
  `resolveOriginChoice` de la app — y lo guarda también en `githubSync.repoId`, reevaluando: con el id el
  repo puede resultar el mismo, renombrado ⇒ nada que resolver; si el GET falla, por nombre; adopta con
  reseteo y hace el pull best-effort, `--no-pull` lo omite; nada pendiente ⇒ lo dice y sale 0), `noteflow logout` para cancelar (`logout` no borra `syncOrigin`, igual que la app) o
  la app de escritorio para "usar solo lo remoto" (el CLI no archiva). `noteflow origin [--json]` y
  `status --json` (`github.origin`) enseñan el estado **sin** adoptar nada. Tests e2e (GitHub y Cloud
  simulados): `tests/cli/originGate.test.ts`.
  **En Windows** `origin merge` / `login --merge` escriben el origen en el `settings.json` compartido, así
  que resuelven **también** la elección pendiente de la app. El CLI no resetea el `sync-state.json` de la
  app (su journal del repo anterior); lo descarta la propia app: ese estado va estampado con su repo
  (`githubRemote`) y, si no coincide con la conexión viva, `ensureStateOfConnection` lo vacía antes de
  drenar nada (`.agents/context/sync/origin.md` § "Origen del dir de notas" → "El estado es de un repo"). Las bases no necesitan nada: el
  almacén compartido va por repo (otro repo, otro almacén), y la adopción con reseteo del CLI vacía el del
  repo nuevo y su `cli-github-state.json` (que también va por `owner`/`repo`).
- `login` **no** escribe `lastSync` (re-login al mismo repo conserva el estado previo; otro repo
  empieza limpio) y hace un primer `pull` automático (salvo `--no-pull` o Cloud activo en el CLI).
- **Todo** `pull` de GitHub (`pull`, su alias `update`, `--force` y el de tras el login) lo escribe
  solo si no quedan **notas aún no subidas** (`localOnlyNoteDirs`: sin `note.md` en el remoto, aunque
  tenga secciones; desde CLI 2.12.0 cuenta sobre `listSyncedNoteDirs`, así que no incluye las notas
  `localOnly: true` de "Notas solo-locales" abajo — concepto distinto pese al nombre); si quedan, conserva el valor previo (o ninguno) y avisa con un texto neutro
  (`… not on GitHub (new here, or deleted on another device) — run 'noteflow push' … if new`): el
  pull del CLI no aplica borrados, así que una nota borrada en otro dispositivo también sale aquí.
- `push` (y `migrate`, que lo llama) lo escribe solo si **ningún** fichero falló al subir — un
  `note.md` fallido es una nota que el repo no tiene; con errores avisa `Last sync not updated`.
- El valor escrito es la hora **de inicio** del comando (`startedAt`, tomada antes de leer el disco,
  como `githubSync.ts`): una nota escrita mientras corre el push/pull queda con `updated > lastSync`.
- La escritura **relee** `settings.json` justo antes de guardar y solo parchea `lastSync` sobre la
  conexión actual (`githubSyncWithLastSync`): si `githubSync` desapareció o apunta a otro
  owner/repo (la app desconectó/reconectó mientras corría el comando), **no escribe nada** — antes
  reescribía la foto leída al empezar y deshacía ese cambio (incluido el token `safe:` en Windows).
  `push` avisa entonces `Last sync not updated (the GitHub connection changed while pushing)`.
- El push automático por comando (`syncPushNoteFiles`) **no** toca `lastSync`.
- **Subida condicionada (espejo de la app):** las escrituras de cada comando y `noteflow push` suben
  fichero a fichero con la comprobación de tres vías de la app (`planConditionalUpsert`: base = la del
  **almacén de bases compartido** con la app, ver "Modelo del sync" abajo; remoto = el sha de GitHub
  ahora; local = el del disco). Base desconocida y un fichero distinto en GitHub = conflicto (nada dice
  que este disco tuviera esa versión; antes subía encima). Desde P1 también los JSON de raíz
  (`githubSendMetadata`: fusiona, sube condicionado y, si GitHub se movió, vuelve a fusionar, hasta 3
  rondas). Nunca un PUT idéntico (commits vacíos). Las escrituras de los comandos pasan por el ciclo de
  escritura del CLI (`.agents/context/cli/core.md` § CLI "Escrituras del CLI: NoteWrite"): suben **solo** los ficheros que
  el comando escribió y, si GitHub se movió, rehacen la operación sobre la versión de allí. Con
  `cloudSync.enabled` en el `settings.json` (la app usa Cloud) GitHub es espejo y todo es incondicional
  (`pushUnconditionally`), como en la app.
- **Fusión de una carpeta cambiada en los dos lados** (`githubResolveConflictDir` → `githubMergeConflictDir`
  → `planGithubDirMerge`, espejo puro de `electron/githubMerge.ts` sobre el `planThreeWayDir` del CLI):
  secciones por ítems (`mergeSectionText`), `note.md` por campos (`mergeAnchorTexts`), `agent.md` por
  bloques (`mergeAgentDoc`) — los tres, código generado desde `electron/` —, con el texto de la base del
  almacén o pedido por sha a `GET /repos/{o}/{r}/git/blobs/{sha}` y verificado (si no lo hay → dos vías).
  Las marcas ⚠️ nombran `os.hostname() + " (CLI)"`. Escribe el resultado bajo el lock de la nota, toma los
  shas remotos como base y sube lo que acaba distinto de GitHub (secciones antes que el `note.md`); un
  fichero remoto que la fusión dejó borrado aquí se borra condicionado, solo si el `note.md` fusionado
  subió. Un `.md` de GitHub sin base que no lista ningún `note.md` (el push a medias de otro dispositivo)
  se deja fuera: ni se baja ni recibe base. Con marcas avisa `Merged with conflicts: "<título>" — both
  versions kept, look for the ⚠️ markers`; una fusión limpia no avisa (`Synced to GitHub`, o en `push`
  `N merged with GitHub`). Una sección borrada en GitHub y editada aquí **ya no** va a una copia: se
  conserva y se vuelve a listar (`.agents/context/sync.md` § "La edición gana al borrado"). **Copia de la carpeta entera**
  (`preserveConflictCopy`: escribe la remota encima y guarda la local como nota nueva, `Conflict: local
  changes kept as "…"`) solo donde no se fusiona: nota cifrada, `note.md` ilegible o ausente en un lado,
  un fichero local ilegible o una fusión que lanza; solo la crea este camino de `noteflow push`
  (las escrituras de los comandos rehacen su cambio sobre GitHub, no copian), y la sube al momento. El `noteflow pull` de GitHub **nunca** crea copia: si una
  carpeta no se puede fusionar, aplica la regla histórica por el `updated:` del `note.md` — salvo una nota
  cifrada aquí que aún no ha subido (su `note.md` no es su base), que deja como está: la subida de la app
  gana (`.agents/context/sync.md` § "La edición gana al borrado" → 7). Paridad con la app: `tests/cli/githubMerge.test.ts` (también e2e contra un GitHub simulado).
- **`noteflow pull` decide fichero a fichero** (`planGithubPullDir`, puro; desde CLI 2.24.1): **`merge`**
  si algún fichero cambió en GitHub desde su base y no es ya ese blob aquí, o difiere en los dos lados sin
  base → `githubPullMergeDir` = la fusión de arriba sin subir nada (baja solo lo que no es idéntico aquí; un
  fichero que no se puede bajar → error de esa nota, nada escrito; avisa `N note(s) … merged with local
  changes GitHub does not have yet — run 'noteflow push'`); **`identical`** → nada (no cuenta como
  `skipped`); **`local-ahead`** (el `note.md` tiene base y nada se movió en GitHub) → `skipped (local is
  newer…)`, lo sube el `push`; **`unknown`** (sin base del ancla: primera conexión al repo, o
  `cloudSync.enabled`) → la regla histórica LWW por el `updated:` del `note.md`. `--force` pisa todo. Una
  sección remota que ningún `note.md` lista nunca se baja ni recibe base (baja cuando llega su `note.md`).
  Bases tras el pull: cada blob del tree solo donde el fichero local ya es ese blob (`nextPulledBases`), los
  shas remotos en las carpetas fusionadas, y una nota borrada en GitHub que sigue aquí conserva las suyas.
  El pull **no aplica borrados** remotos: avisa `N local notes not on GitHub (new here, or deleted on
  another device)`. Sí retoma los borrados que dejó a medias un `noteflow delete` de este equipo
  (`drainGithubDeletes`) y, antes del bucle de carpetas, la reparación única de ficheros vaciados
  (`repairEmptiedFiles`). Tests: `tests/cli/githubMerge.test.ts` § "noteflow pull: file by file against
  the bases".
- **`noteflow push`:** sube todo lo local (`N pushed`), salvo los ficheros que otro comando vivo de este
  equipo está enviando (`sayInFlightElsewhere`: `N file(s) left to another noteflow command that is
  sending them now`). Las carpetas con una sección borrada aquí cuyo borrado GitHub no ha confirmado van
  como escritura de la nota, **el borrado primero** (`foldersAwaitingDeletes` → `pushNoteFoldersAsWrites`,
  `<dir>/: deleting what was deleted here first`). Borra en GitHub las secciones **retiradas** aquí
  (`planGithubPushDeletions`: tenía base, ya no está, la carpeta sigue y el `note.md` de la base la listaba
  y el local no; condicionado a su base) y retoma los borrados apuntados (`drainGithubDeletes`: una nota
  entera, todo o nada y solo si GitHub tiene exactamente lo que quedaba por borrar; si allí cambió o volvió,
  se suelta y lo dice: `… not deleted on GitHub: it changed or came back there meanwhile — 'noteflow pull'
  brings it back`). Un fichero borrado allí y sin cambios aquí no se sube (`goneThere`: el borrado de otro
  se respeta); una nota borrada allí con algún fichero cambiado aquí vuelve entera (`noteGone`). Una nota
  borrada aquí por otro medio (la app, a mano) nunca se borra en GitHub desde el `push`.
- **Borrados desde comandos:** `noteflow delete` apunta el borrado en `cli-github-state.json` →
  `pendingDirDeletes` (`{ruta: blob}` de lo que va a borrar) **antes** de borrar la carpeta, y no borra
  nada en GitHub si algún fichero de la nota cambió allí desde su base (`remoteDirChangesSinceBase`; el
  siguiente `pull` la vuelve a bajar). La app de este equipo lee esa entrada y no vuelve a bajar la carpeta
  mientras GitHub siga en esas versiones (`.agents/context/sync.md` § "Coordinación de la app y el CLI"). `noteflow section delete` no borra
  una sección cambiada en GitHub. Un borrado que falla (red) queda en `pendingDeletes`/`pendingDirDeletes`
  para el siguiente `push`/`pull` (`run 'noteflow push' to retry`).
- **Metadatos en `noteflow pull`** (`METADATA_FILES`; el `push` sube todos): con base igual al sha del tree
  → no se toca (si difiere de la base, lo apunta para el `push`); si no, `planGithubMetadataPull` (el de la
  app, paridad en `tests/electron/githubMetadata.test.ts`): con base y editado aquí también → fusión a tres
  vías con el texto de la base (`mergeMetadata`); con base y solo cambiado allí → el remoto; **sin base** →
  copia de lo local en `<dir de ajustes del CLI>/github-metadata-backups/<ISO>/` y unión por `id` de
  groups/folders. Si lo local gana un choque sin texto de base, la versión de GitHub se guarda también ahí
  (`<fichero>.remote.json`). El pull no sube nada: si lo local queda distinto avisa `<fichero> has local
  entries not on GitHub — run 'noteflow push' to upload`. Los comandos `group …`/`folder …` sí suben al
  momento (`syncMetadataWrite`, P1), bajo el lock del fichero.

⚠️ **CLI con Cloud + app con GitHub sobre el mismo `settings.json`:** un pull de Cloud del CLI deja en
disco notas que no están en el repo de GitHub, y la app solo desactiva su regla de borrado si
`cloudSync.enabled` (`isCloudSyncEnabledFailClosed` no mira `cliCloud`). Desde la etapa 1 eso ya no borra
nada: la regla solo borra una carpeta ausente del remoto si **todos** sus ficheros siguen en su base de
GitHub, y esas notas no tienen base, así que la app las **sube** al repo (`restoreRemoteDir`). Efecto que
queda: el repo de GitHub recibe notas que el usuario sincroniza por Cloud. Arreglo sugerido (no
implementado): `isCloudSyncEnabledFailClosed` devuelve true también con `cliCloud.enabled === true`, y
el CLI marca `githubSync.needsFullReconcile` en `cloud login` y `cloud logout`.
