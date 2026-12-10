# NoteFlow — Sincronización (GitHub y lo común con NoteFlow Cloud)

> Lo común a GitHub y NoteFlow Cloud, a la app y al CLI — la base única por disco, la fusión por ítems, la
> regla «la edición gana al borrado», los metadatos de raíz, la coordinación app ↔ CLI, lo que es distinto a
> propósito, lo que queda sin cubrir y el arnés de pruebas — está en § "Modelo del sync: una base por disco,
> fusión por ítems". El motor de Cloud, en `monetization.md` § 4.

### Interfaz `SyncProvider` (`electron/syncProvider.ts`) — fase 4.2, tramo 2

`main.ts` **no llama a `githubSync` en duro** en el flujo de escritura de notas: enruta por
`getActiveSyncProvider()`, que devuelve el backend activo — **NoteFlow Cloud si
`settings.cloudSync.enabled` (prioridad), GitHub en caso contrario**. Son **mutuamente
excluyentes**: esta función es la única fuente de verdad (el tick del autosync de GitHub se salta
si Cloud está habilitado), y la página Settings → Sync lo comunica visualmente (vista general del
backend activo; con Cloud activo, GitHub conectado sale en "Other providers" con badge "Paused" y
el mapa lo dibuja como espejo en pausa, y GitHub sin conectar sale como "Not connected" con acceso a
un detalle solo informativo — ver `monetization.md` § 4 "Settings UI").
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
`electron/accountTransition.ts` (ver `monetization.md` § 4 "Cerrar sesión" y § 3 "Auto-activación…"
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
que el auto-sync (`runCloudSyncCycleOnce` vía el runner single-flight, ver `monetization.md` § 4 "Orden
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
edición): detalle del motor en `monetization.md` § 4. Las **bases** de los dos backends (de qué versión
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
`monetization.md` § 4 "Deletes = tombstones".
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
bloquea (`hasPendingPullRetries`). Detalle en `monetization.md` § 4 "Pull incremental".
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
allí mientras aquí se escribía en claro: la copia lleva lo de aquí; § "La edición gana al borrado" → 7), un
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
alarmas duplicadas…) en `monetization.md` § 4 "Subidas condicionadas" → "Copias de conflicto".

📌 **Subir lo pendiente antes de una captura del historial (`flushPathForSnapshot`).** Antes de
restaurar una versión, el panel de historial pide guardar en el historial el texto **actual** de la
sección (IPC `cloud:versions-snapshot` → RPC `cloud_snapshot_file`, ver `monetization.md` § 4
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
ver `monetization.md` § 4 "Cliente CLI (headless)".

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
  también implementa (§ "Origen del dir de notas"): `stale: true` (origen guardado `stale` + notas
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
  drenar nada (§ "Origen del dir de notas" → "El estado es de un repo"). Las bases no necesitan nada: el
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
  escritura del CLI (`patterns.md` § CLI "Escrituras del CLI: NoteWrite"): suben **solo** los ficheros que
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
  conserva y se vuelve a listar (§ "La edición gana al borrado"). **Copia de la carpeta entera**
  (`preserveConflictCopy`: escribe la remota encima y guarda la local como nota nueva, `Conflict: local
  changes kept as "…"`) solo donde no se fusiona: nota cifrada, `note.md` ilegible o ausente en un lado,
  un fichero local ilegible o una fusión que lanza; solo la crea este camino de `noteflow push`
  (las escrituras de los comandos rehacen su cambio sobre GitHub, no copian), y la sube al momento. El `noteflow pull` de GitHub **nunca** crea copia: si una
  carpeta no se puede fusionar, aplica la regla histórica por el `updated:` del `note.md` — salvo una nota
  cifrada aquí que aún no ha subido (su `note.md` no es su base), que deja como está: la subida de la app
  gana (§ "La edición gana al borrado" → 7). Paridad con la app: `tests/cli/githubMerge.test.ts` (también e2e contra un GitHub simulado).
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
  mientras GitHub siga en esas versiones (§ "Coordinación de la app y el CLI"). `noteflow section delete` no borra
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

### Modelo del sync: una base por disco, fusión por ítems (CLI 2.27.0, 2026-11)

Rediseño de la auditoría de sync de 2026-11 (etapas 1–8 y pasada de producción P1–P3). Vale igual para
GitHub y NoteFlow Cloud, para la app y para el CLI, salvo donde se dice. Sustituye a lo de antes, que ya
**no existe**: bases separadas por proceso (el CLI con sus propias cachés y los parches para adoptar las
de la app: `adoptAppBases`/`appShas`, `adoptAppCloudBases`/`floors`, `holdAppSyncedUploads`,
`readDesktopCloudState`, `cliSyncState.ts`, `cloudBaseStore.ts`), versiones propias en memoria
(`ownVersions`/`adoptOwnVersion`, `scheduledSaves`, `unconfirmedUploads`, `catchUpHandouts`), el salto del
catch-up en vivo cuando el CLI sincronizaba solo (`cliSyncsBackend`), la fusión por líneas (diff3 en
`mergeSectionText`, `merge3` en el renderer, `pickAgentTaskLine`/`settleAgentTaskHunk`/`settleAgentTaskEdit`
para las líneas de tarea) y la copia de conflicto de GitHub para una sección borrada allí y editada aquí.

#### La base y el almacén compartido (`electron/baseStore.ts`, `electron/diskBases.ts`)

- **Qué es una base.** `base[rel]` = la versión del remoto de la que **desciende el fichero de este
  disco** (GitHub: `{sha}` del blob; Cloud: `{seq, hash}`, con `hash` = `hashForBase`, que en un `note.md`
  ignora los `updated`). Es un hecho del disco, no de cada proceso: la app, cada comando del CLI y un build
  de desarrollo sobre el mismo dir de notas leen y mueven **la misma**. `baseStore.ts` es lógica pura sin
  imports, generada también dentro de `cli/noteflow.js` (`scripts/gen-cli-section-merge.cjs`); el lado de
  disco es `diskBases.ts` en la app y la sección "Shared bases" del CLI.
- **Dónde.** `<dir de ajustes del CLI>/sync-bases/<clave>/state.json` (+ `.bak`). El dir de ajustes del CLI
  es `%APPDATA%\noteflow` o `$XDG_CONFIG_HOME|~/.config/noteflow`, **también para la app** (incluido macOS y
  `npm run dev`; `syncBasesRoot()`). `<clave>` = 32 hex del sha-256 de `[dir de notas, backend, owner/repo
  en minúsculas | userId]` (`baseStoreKeyText`; el dir, sin mayúsculas en win32/darwin). El dir de notas es
  el real (`storeNotesDir`: `realpath` del dir o, si aún no existe, de su antecesor más cercano más el
  resto tal cual, para que la clave no cambie al crearlo; igual en el CLI). Otro `NOTEFLOW_NOTES_DIR` →
  otro almacén. Un repo renombrado o transferido con el mismo `repoId` encuentra el almacén de su nombre
  anterior.
- **Formato** (`BaseState`, `version: 1`): `{backend, notesDir, remote, repoId?, files: {rel: base},
  sent: {rel: [{hash, at, stamp?}]}, legacy: {fichero: {sig, entries?}}, restored?: true, revived?: {rel:
  {at, anchor}}}`.
- **Textos de las bases** (para fusionar a tres vías). GitHub: `sync-bases/<clave>/content/<sha del blob>`,
  solo de ficheros de nota de ≤ 2 MB que ya tenían base; si falta, se pide el blob por sha a GitHub (es
  inmutable). Cloud: `userData/cloud-base-content/<sha-256>` (la app) y
  `<dir de ajustes del CLI>/cli-cloud-base-content/<sha-256>` (el CLI); cada proceso escribe en el suyo y lee
  los dos (`contentDirs`). Desde P1 se guardan también los de `note.md` (sin los sellos `updated`) y los de
  los JSON de raíz. La poda (`pruneContent`) solo quita lo que ninguna base referencia, nunca un texto de
  menos de 10 min (un proceso guarda el texto **antes** que la base que lo apunta) ni nada si no se conoce
  ninguna base.
- **Invariantes** (cabecera de `baseStore.ts`):
  - **I1** La base se mueve solo cuando el disco ya tiene esa versión (o una descendiente): tras escribir
    el disco en un pull o una fusión, o al confirmarse la subida de lo que el disco tenía.
  - **I2** Fichero a fichero, al confirmarse **cada** subida (no al final del comando ni del pull).
  - **I3** Planificar (leer disco + base) y aplicar (escribir disco, después mover la base) van bajo el
    **lock de la nota** (`agentLock.ts`, el mismo que usa el CLI), en todos los procesos. Nunca se espera
    red con el lock: se lee la red fuera y se replanifica dentro.
  - **I4** Una base que se movió después de leer un listado no se usa con ese listado (la carpeta se
    aplaza: `readListingBases`/`listing.movedUnder` en el pull de GitHub de la app; en el CLI la base viaja
    con el texto que leyó, `snap.at`). Caso real F17: una sección que el CLI aún subía volvía a su texto
    anterior.
  - **I5** Base conocida cuyo texto no se puede leer → aplazar. Sin base → dos vías (se conserva todo).
- **Escrituras.** Solo leer-modificar-escribir bajo el lock del almacén (`:sync-bases-<clave>` en
  `agent-locks/`); sin él, `update`/`reset` lanzan **`BaseStoreBusyError`** y no escriben nada. La app espera
  el lock 60 ms (`STORE_LOCK_WAIT_MS`); si no lo tiene, conserva sus cambios en su vista (`BaseView`) y
  reintenta cada 300 ms sin bloquear (`saveBases`): como mucho queda por detrás del disco — eso se fusiona,
  nunca se pisa. El CLI espera hasta 30 s (`STATE_LOCK_WAIT_MS`). Cada movimiento es condicional
  (`applyBaseMoves`: solo si la base sigue siendo la que el proceso vio; si otro proceso la movió, la suya
  es más nueva y se queda; en Cloud una `seq` mayor gana siempre). Escritura atómica, con `.bak` como
  mucho una vez por minuto. Coste: cada movimiento reescribe el `state.json` entero (~12–14 ms con 6.000
  bases; dos escrituras por fichero subido).
- **Lecturas.** `read()` relee el fichero solo si cambió (firma mtime + tamaño + inodo). Fuera del lock de
  nota vale una lectura de hace ≤ 50 ms (`RECENT_READ_MS`); dentro, siempre en fresco (`lockedState()`).
  Los ficheros de versiones anteriores se vuelven a mirar como mucho cada 2 s. Un error de E/S (el EBUSY
  de Windows mientras otro proceso reemplaza el fichero) es **`BaseStoreUnavailableError`**, no corrupción:
  se usa la lectura anterior, marcada `stale` (`basesFresh()` false), y con ella **no se decide nada
  destructivo** (ni borrar ni pisar el disco: esa carpeta espera al siguiente pull); sin lectura anterior,
  el error sube. El CLI (`snapNote`) reintenta 8 × 100 ms y, si sigue sin poder leer, no sube nada (lo
  escrito queda pendiente): `Sync postponed: … — run 'noteflow push' to retry`. Solo «se leyó y no es un
  estado» es corrupto: se aparta como `state.json.corrupt-<ms>` y se usa el `.bak`, con `restored: true`.
- **`restored`** (bases sacadas del `.bak`, que puede no tener las últimas): no autorizan borrados locales
  (GitHub: una carpeta ausente del remoto vuelve a subir, `restoreRemoteDir`); en Cloud obligan a
  reconstruir las bases por contenido (bootstrap) antes de subir; un JSON de raíz con base sin texto se
  aplaza hasta 3 pulls. La marca se quita tras un pull completo sin errores.
- **`sent`** (registro persistente de envíos). Antes de cada PUT/RPC de una versión que el disco tiene se
  apunta `{hash, at, stamp?}` (`stamp` = `updated_at` de la fila de Cloud). Confirmada → base, y sale con
  las anteriores. Rechazo limpio (4xx, `stale`) → sale. Duda (corte, timeout, 5xx, respuesta ilegible,
  proceso muerto) → se queda (hasta 16 por fichero, 7 días). Una versión del remoto que está en `sent` es
  **propia**: pasa a ser la base sin fusión (I1: el disco desciende de ella). Si el almacén está ocupado,
  los cambios de `sent` esperan en la vista y van con el siguiente guardado (`BaseView.push`, hasta 500).
  Por cliente:
  - **App, GitHub** (`adoptSentVersion`): solo para ficheros cuyo blob listado no es su base y que tienen
    algo en `sent` (lectura de `sent` una vez por pull). Si el disco no es ni esa versión ni la base,
    adopta. Si el disco **volvió a la base** (A → B enviado → A otra vez aquí), esos bytes pueden ser el
    cambio de otro dispositivo: solo adopta si el commit más reciente de la ruta
    (`GET /commits?path=…&per_page=1`, la única petición extra, solo entonces) cae entre 3 s antes y 120 s
    después del envío, en hora del servidor (cabecera `Date`); si no se puede preguntar, la carpeta se
    aplaza.
  - **CLI, GitHub** (`adoptGithubSent`): en el caso A → B → A **no** adopta (lo toma por un cambio de otro:
    a lo sumo una fusión de más). Diferencia consciente con la app.
  - **Cloud, app y CLI** (`ownEchoHashes`): una fila propia se reconoce por hash **y** `updated_at`: las
    subidas en la red ahora mismo (en memoria) y las de `sent` con `stamp`; una de `sent` no cuenta si el
    disco ya es esa versión.
- **`revived`** (desde P2). Secciones que este disco **volvió a escribir sobre un borrado** hecho en otro
  sitio (la edición ganó: `keep-local`), con la base del `note.md` de la carpeta en ese momento (`anchor`:
  su sha o su `seq`). Es la prueba de que la edición ganó: una vez subida, su versión es una base normal y
  un `note.md` que la deja de listar pasaría por un borrado en camino. Se pone al reconciliar la carpeta
  (`revivedChanges`); se quita cuando se reconcilia **o aterriza la subida propia** de un `note.md`
  posterior (otra base que `anchor`) que la lista (`revivedSettledBy`, nunca con un `note.md` cifrado),
  cuando el fichero ya no está, o a los 30 días. Un cliente anterior que reescriba el almacén la pierde
  (solo se pierde la prueba).
- **Los ficheros de estado de antes** (`sync-state.json` y `cloud-sync-state.json` de la app,
  `cli-github-state.json` y `cli-cloud-state.json` del CLI) **se siguen escribiendo**, cada uno por su
  proceso, con una copia de las bases y `sharedBases: true` (espejo para una app o un CLI anteriores) y con
  el diario de ese proceso. **Importación** (`importLegacy`): en el primer uso, y cada vez que uno cambia
  sin nosotros (una versión vieja escribió y su escritura quitó `sharedBases`), por fichero: si coinciden →
  esa; una sola fuente → esa; si difieren → la que el disco es exactamente; si no, en Cloud la `seq` menor
  (a lo sumo una fusión) y en GitHub ninguna. Lo que escribió esta versión (`sharedBases`) no es fuente
  fiable: tras perder el almacén solo cuentan sus entradas que el disco es exactamente. Un fichero del CLI
  sin `notesDir` es del dir por defecto; de otro dir, solo lo que coincide con el disco.
- **Reset.** Otra cuenta, otro repo o notas sustituidas (adopción de origen con reseteo, cambio de
  cuenta): `reset()` + `forgetStoresOfDir` (los almacenes de ese dir y backend, salvo el vivo).
  Desconectar GitHub (app: `disconnectGitHub`; CLI: `logout`, o `login` a otro repo) olvida los de GitHub
  de ese dir. Cerrar sesión de Cloud **no** los borra (apagar Cloud conserva el estado para la misma
  cuenta); los vacía el primer uso con **otra** cuenta (`resetCloudSyncState` en la app,
  `clearCliCloudBases` en el CLI).

#### El diario de pendientes (uno por proceso)

- **App:** `ops` de `sync-state.json` / `cloud-sync-state.json` (`upsert`, `delete`, `deleteDir`; flags
  `stale`, `force` — solo Cloud —, `conflictCopied`, `recovered`). Ficheros atómicos con `.bak`
  (`electron/syncStateFile.ts`, igual en el CLI); un estado leído del `.bak` no aporta borrados pendientes
  (`journalDropDeletes`: pudieron hacerse y deshacerse en otro sitio) y en Cloud quita
  `basesBootstrapped` (se reconstruyen las bases por contenido).
- **CLI con Cloud:** `cliCloud.pendingUpserts` / `forceUpserts` / `pendingDirDeletes` de su `settings.json`.
- **CLI con GitHub** (desde la etapa 3): `cli-github-state.json` → `pendingUpserts`, `pendingDeletes`
  (sección → blob que se puede borrar) y `pendingDirDeletes` (nota → `{ruta: blob}` de lo que queda por
  borrar). Los drena el siguiente comando que escriba esa nota (`withPendingFiles`), `noteflow push` y
  `noteflow pull`.
- **Lo que un proceso deja pendiente lo termina el otro** (auditoría F1):
  - **App ← CLI:** las subidas pendientes del CLI (`pendingUpserts` de los dos backends) las toma también la
    app en cada drenaje de su diario (`retrySyncJournal`, en cada ciclo y al arrancar:
    `takeOverCliLeftovers` + la regla pura `cliLeftoversToTakeOver` de `liveCatchUpLogic.ts`). Así el último
    informe de un agente cuyo comando falló por la red no espera a un `noteflow` que nadie va a ejecutar. Las
    apunta como `upsert` propios y las sube condicionadas a la base compartida (si el remoto se movió, el op
    queda `stale` y lo fusiona el pull). Solo ficheros de carpeta de nota, en disco, distintos de su base o sin
    ella, que la app no tenga ya en su diario, y **nunca** de una nota con un comando del CLI enviando ahora
    (`.sending` vivo). Un `note.md` de Cloud cuyo hash base dice «igual» puede diferir en sus `updated`: antes
    de tomarlo se lee su fila y, si ya tiene ese texto exacto, no se sube (una vez por texto y sesión; si no
    se puede leer, espera al siguiente ciclo). El diario del CLI no se toca: el siguiente comando encuentra
    el fichero en su base y lo quita. Los borrados pendientes del CLI (`pendingDeletes`, `pendingDirDeletes`)
    no los toma la app: los respeta y los termina el CLI (un borrado de sección sí acaba hecho, porque el
    `note.md` tomado espera a él: «borrar primero»).
  - **CLI ← app:** solo `noteflow push`, que sube todo lo que difiere de su base. `noteflow pull` y las
    escrituras no suben lo pendiente de la app («Nothing else does», `drainGithubPending`); la app lo drena en
    cada ciclo y al arrancar.
- `noteflow delete` apunta el borrado remoto **antes** de borrar la carpeta (`pendingDirDeletes`, los dos
  backends): la app lo lee (abajo) y el siguiente `push`/`pull` lo retoma.

#### La fusión de una sección, por ítems (`electron/sectionMerge.ts`)

- **Una sola fuente**, pura y sin imports: la usan el proceso main (pull de Cloud, fusión de GitHub), el
  renderer (`src/lib/contentMerge.ts`) y el CLI, que la lleva transpilada entre
  `// <generated electron/sectionMerge.ts …>` y `// </generated>`. El mismo script
  (`scripts/gen-cli-section-merge.cjs`; `--check` y `tests/cli/sectionMergeGenerated.test.ts` fallan si el
  bloque del CLI no es el de la fuente) genera también `anchorMerge.ts`, `metadataMerge.ts` y
  `baseStore.ts`. Vectores para validar el port del móvil: `tests/sync/vectors/section-merge.json`.
- **Modelo:** una sección es una secuencia de bloques (un ítem de lista con sus líneas de continuación,
  una línea suelta, un título, una tabla, una valla de código, un dibujo, un bloque ⚠️ existente)
  separados por líneas en blanco. Cada bloque de la base se busca en los dos lados (por su id 🤖, su
  texto o una edición clara de él) y entonces: **pertenencia** (añadido en un lado → se queda; borrado en
  uno → se va, salvo que el otro lo cambiara: la edición gana al borrado); **atributos** de un ítem
  (sangría, viñeta, número de una lista numerada, casilla, marcador 🤖, fecha 📅, alarma ⏰, importancia 🔺 y
  texto, cada uno una fusión de tres vías: marcar una tarea y editarla en el otro lado nunca chocan); **orden** a tres vías por cada par de bloques. Solo el mismo texto escrito
  distinto en los dos lados es conflicto, y entre marcas ⚠️ va **solo ese bloque**, con el id 🤖 en su
  primera versión.
- **Garantías** (tests en `tests/sync/sectionMerge*.test.ts`): no se pierde texto de ningún lado (hay
  además una red detrás del algoritmo); mismo resultado con los lados intercambiados, salvo las
  etiquetas; volver a fusionar el resultado con cualquiera de los lados da el resultado. Coste acotado
  (más de 1.000 diferencias en el centro de un diff: no se alinea).
- **Un bloque ⚠️ existente es opaco**: ni se parte ni se anida; si un lado lo resolvió y el otro no lo
  tocó, gana la resolución. Se reconocen las marcas EN/ES y las de clientes viejos, y se toleran bloques
  anidados o sueltos heredados sin perder texto.
- **Etiquetas de las marcas:** las de main (`sync.conflictMarkers` de `electron/i18n.ts`, con el equipo
  que fusiona y la hora; el CLI nombra `hostname (CLI)`) o, en el renderer, las de
  `editor.conflictMarkers` («version that was being edited» / «version already saved», sin hora). La
  línea de cierre es la misma en los dos.
- **Tablas:** fila a fila por su texto; una fila editada en los dos lados, celda a celda; nunca marcas
  dentro de una tabla (el conflicto envuelve la tabla entera). Sin base, una tabla cambiada en los dos
  lados no se fusiona por filas (caso abierto `table-two-way-without-a-base`). **Vallas de código:** por
  líneas, y solo si el resultado sigue siendo una valla cerrada. **Dibujos** (`note-format.md` § dibujo):
  atributos del marcador; escena elemento a elemento por `id`; fuente Mermaid por líneas; un choque deja
  **las dos versiones enteras** del dibujo entre marcas (cada una sigue siendo un dibujo). Dos dibujos
  creados en el mismo punto quedan como dos bloques. **Kanban**: por sus marcadores, con pruebas.
- **Línea de una tarea de agente:** el marcador 🤖 es un atributo más del ítem. Dos estados distintos
  del mismo id → el más avanzado (`queued` < `running` < `waiting` < `interrupted` < `review` < `failed`
  < `done`, `tieMarker`); marcador frente a ninguno → gana el marcador, salvo que la base diga que un lado
  lo quitó (un `task dismiss` con base se respeta); texto cambiado en un lado y estado en el otro → una
  línea con los dos. Ya no hay reglas aparte para la línea de una tarea.
- **`agent.md`** se fusiona por bloques con `mergeAgentDoc` (§ "`agent.md` en el sync").

#### `note.md`, por campos (`electron/anchorMerge.ts`)

- **`mergeAnchorTexts`** (lo llama `mergeAnchors` de `cloudSyncLogic.ts`, que le pasa el texto de la base
  comprobado contra su hash). Con base, campo a campo: título, grupo, carpeta, favorito, archivado, caducidad,
  `localOnly`, cifrado, etiquetas como conjunto, secciones por fichero (nombre, modo, `aiHidden`, sus
  campos y el orden), claves desconocidas a tres vías (una que la versión no conoce nunca se quita). Choque
  real de un campo: gana el lado con `updated` mayor (empate: un orden propio, el mismo en todos los
  dispositivos). Sin base y cambiados los dos: el remoto más lo que solo tiene lo local (secciones en disco,
  etiquetas, favorito, `aiHidden`). Un resultado que no es exactamente un lado lleva el `updated` mayor
  + 1 ms: cualquier dispositivo que fusione esos dos escribe los mismos bytes, y fusionar otra vez no
  cambia nada. `whole` = no se puede fusionar (ilegible, o cifrado con contenidos distintos en los dos
  lados) → copia de la carpeta entera.
- Lee el frontmatter como bloques de texto, sin librería YAML: lo que nadie tocó conserva su texto exacto
  (una fusión nunca reformatea la nota) y lo que no entiende con seguridad es ilegible, nunca mal leído. Va
  generado en el CLI: app y CLI escriben los mismos bytes.
- **Solo sellos** (`anchorOnlyStamps`): todo guardado reescribe `updated`, así que dos dispositivos que
  tocan secciones distintas siempre tienen dos `note.md` distintos. Si el único cambio son los `updated`, un
  rechazo **no** dispara la resolución de la carpeta: `settleAnchorUpload` dice `done` (el remoto ya es lo
  que debe haber) o `upload` (el `updated` máximo, encima de la versión recién leída); `holds` false = el
  remoto cambió otra cosa, así que el disco se queda como está, con su base, y lo trae el siguiente pull.
  Nunca es «solo sellos» un `note.md` que deja una sección que este disco borró mientras el `note.md`
  remoto se movió (`ownSectionDeletions`: va a la fusión), ni uno que deja de listar una sección editada
  allí. Cifrar aquí sobre un `note.md` en claro allí (de una base en claro) sube siempre, cambiara allí lo
  que cambiara (`settleAnchorUpload`; abajo, regla 7).
- **Ninguna sección con fichero queda sin listar** (una huérfana que la siguiente escritura de la carpeta
  borraría): una sección que lista un solo lado sigue listada mientras su fichero esté en disco (o sea una
  adición en camino), y las que el plan deja en disco (`keptLocalSectionFiles`) o vuelve a escribir desde
  el remoto (`restoredRemoteSectionFiles`) se listan siempre; `relistAnchorSections` lo garantiza al final.

#### La edición gana al borrado (P2)

Una regla única en GitHub y Cloud, app y CLI: se conserva lo que quien borra no había visto, y una sección
conservada sigue listada.

1. **Borrar primero, `note.md` después.** Un `note.md` que deja de listar una sección no sube mientras esa
   sección tenga base en este disco y falte de él (`sectionDeletesAwaited`, `cloudSyncLogic.ts`, espejo a
   mano en el CLI): antes va el borrado del fichero, condicionado a su base. **La base hace de diario**: si
   no hay borrado apuntado (lo hizo otro proceso, se perdió la respuesta o el diario) se apunta entonces.
   App: la subida del `note.md` devuelve `'held'` y su op espera al drain. CLI: `withPendingFiles` añade
   esos borrados a la escritura y `takeToRemote` borra/sube las secciones antes que el `note.md`; si un
   borrado falla, el `note.md` espera (`it waits for the deletion of a section that could not be done`).
   El orden inverso (`sectionDeleteWaitsForAnchor`) queda solo para notas cifradas.
2. **Una sección viva sigue listada.** Si el `note.md` remoto deja de listar una sección que aquí está en
   disco y listada, y su fichero sigue vivo allí **con prueba de que una edición ganó** (su versión allí no
   es la base de aquí, o tiene marca `revived`), la fusión la mantiene listada (`keepAliveSections`; en el
   fast-forward de GitHub, `dropsLiveSection` manda la carpeta a la fusión). Una escritura del CLI que sube
   su `note.md` sobre ese remoto también la deja listada (`liveSectionsThere`, misma prueba y solo con el
   fichero vivo allí; C2-R10: antes la quitaba y la sección quedaba invisible). Sin prueba, una sección sin
   cambios junto a un `note.md` que la quita es un borrado en camino y se borra.
3. **Quien borra comprueba.** App (`dropsSectionBackThere`, GitHub y Cloud): antes de subir un `note.md`
   que deja una sección que listaba el `note.md` de su base, mira si su fichero volvió a existir allí (una
   edición le ganó al borrado ya confirmado). CLI: `takeToRemote` (`cameBack`/`anyBack`) mira solo los
   borrados de su propia escritura — si uno vuelve a estar allí, se juzgan otra vez él y el `note.md` —, y al
   rehacer el `note.md` sobre el remoto (`patchAnchor`) no deja de listar una sección que allí sigue viva
   (`aliveThere`). Entonces no sube (`stale` / `RemoteChangedError`): el pull trae la
   sección y la vuelve a listar.
4. **GitHub hace lo mismo que Cloud:** una sección borrada en GitHub y editada aquí ya no va a una copia;
   se conserva (`keep-local`) y se vuelve a listar. Una subida de la app de un fichero con base que GitHub
   ya no tiene (404) se retiene para el pull (antes lo recreaba sin listar). En el CLI, `upsertRemoteFile`
   distingue `goneThere` (borrado allí y sin cambios aquí: el borrado se respeta, `noteflow push` ya no
   resucita notas ni secciones borradas en otro lado) de `conflict` / `noteGone` (cambiado aquí: la
   edición gana; si se borró la nota entera, vuelve entera).
5. **Cloud:** un borrado de sección rechazado (`remoteEditBeatsDelete`) queda `stale` en el diario hasta
   el pull, que lo completa al aplicar la fila (cada pull decide los borrados `stale`,
   `settleStaleDeletes`). La puesta al día (`flushPendingLocalChanges`) sube un fichero conservado sobre una
   lápida si ningún diario (de la app o del CLI, `cliCloudPending`) tiene su subida: un diario perdido.
6. **Borrar una nota: todo o nada.** GitHub no sigue borrando secciones si falla el DELETE del `note.md`;
   si alguien repone el `note.md` a mitad, se reponen las secciones ya borradas (con el texto leído antes
   de borrar y, en Cloud, condicionado a la lápida). Un `deleteDir` sobre una nota cambiada allí no borra
   nada y la nota vuelve en el siguiente pull. Y al revés: una nota borrada en otro dispositivo mientras
   aquí había una edición sin subir **vuelve en su sitio, entera**, en los dos backends (en Cloud, también
   cuando el servidor ya había rechazado esa subida contra la lápida — la op `'lost'` de
   `planAnchorTombstone` —: antes se guardaba como copia de conflicto y la nota seguía borrada). Si todo
   lo de aquí es su base (el servidor ya lo tenía: quien borró lo vio), el borrado se aplica sin copia.
7. **Cifrar contra un cambio (el cifrado gana).** Nunca quedan secciones en claro junto a un `note.md`
   cifrado en el remoto, y nunca se pierde texto: lo que no puede ir dentro del cifrado se guarda como nota
   aparte **sin cifrar** («(unencrypted copy …)», aviso `unencryptedCopies` en la tarjeta del botón de sync).
   GitHub y Cloud, igual:
   - **Quien cifra:** su `note.md` cifrado sube sobre el `note.md` en claro de allí **cambiara lo que
     cambiara** (sellos, secciones borradas, renombradas o nuevas, título: `settleAnchorUpload`; con base en
     claro conocida). Lo que allí cambió de los campos que un `note.md` cifrado guarda en claro (título,
     etiquetas, archivada, favorita, grupo, carpeta, caducidad, `localOnly`) se lleva al cifrado
     (`encryptedOverPlain`, sello = el mayor + 1 ms); un cambio de sus secciones (borrar, renombrar, reordenar)
     cede (no se puede meter en un cifrado que este lado no lee; no hay texto que perder). Sus borrados de secciones **y de `agent.md`**
     esperan a que el `note.md` cifrado esté arriba (`sectionDeleteWaitsForAnchor`) y van condicionados a lo
     que cifró: uno que encuentra otra versión allí la guarda aparte y la borra
     (`recoverSectionOfEncryptedNote`). Si el pull llega antes que esa subida, no resuelve la carpeta (la
     resolución pondría el cifrado en una copia): Cloud (`planThreeWayDir` con `encryptionWins`,
     `encryptsOver`) sube el cifrado encima de esa versión; GitHub rearma la subida y deja la carpeta
     (`incomplete`), solo si esa subida va a subir (`planRefusedAnchorUpload` → `upload`, la misma decisión). Si aun así el cifrado pierde (la base que no se puede leer, la nota cifrada distinta en
     los dos lados), `agent.md` vuelve con el resto.
   - **Secciones sueltas (`strays`):** una sección en claro allí junto al `note.md` cifrado de aquí que este
     disco nunca tuvo (ni fichero, ni base, ni borrado apuntado: una sección creada en otro dispositivo, o
     escrita de nuevo sobre un borrado) no se baja junto al cifrado: el pull apunta su borrado, el drain lo
     ve rechazado (este disco nunca tuvo esa versión) y la guarda aparte. Cloud: `plan.strays`; GitHub: el
     pull, con el `note.md` local cifrado igual al de allí. Solo la ve así quien cifró (otro dispositivo
     tiene esas secciones en disco y con base hasta que llega su borrado).
     Las que **lista el `note.md` en claro sobre el que sube el cifrado** (la sección creada allí justo antes)
     no esperan a ese pull: quien cifra las **lee antes de subir** su `note.md` cifrado y, en cuanto sube, las
     guarda aparte **con el nombre que tenían** y apunta su borrado con esa versión ya recuperada
     (`readStraysOfEncryption` + `keepStraysApart`; GitHub en `upsertRemoteFileNow`, Cloud en
     `settleStaleAnchor` y, si el pull llega antes, en el ejecutor de `plan.strays` con el `note.md` de allí en
     claro). Antes se leían solo en la recuperación, después de que el cifrado estuviera arriba, y otro
     dispositivo que ve el `note.md` cifrado puede borrarlas antes como restos del cifrado (el modelo del móvil
     nuevo lo hace con la sección que acaba de crear): el texto se perdía (F5, `encryptionCrossing.test.ts`).
     Una versión escrita encima mientras tanto la recupera el borrado condicionado, con su propia copia.
   - **Quien edita:** cuando el `note.md` de allí pasa a estar cifrado (desde una base en claro: no si es este
     lado el que quita la contraseña) y aquí hay secciones en claro **sin
     subir** (`unsentSections`: distintas de su base conocida o, sin ella, con subida en el journal; no las que
     el servidor ya tiene igual), la carpeta pasa entera a la versión cifrada y lo
     de aquí va a la copia (la de conflicto, en claro); nunca se vuelve a subir en claro junto al cifrado
     (antes Cloud la re-subía sobre la lápida, «la edición gana al borrado», y el modelo del móvil nuevo la
     borraba una y otra vez). Sin nada sin subir, sus secciones en claro ceden (se aplican las lápidas). Abierto:
     un cambio de título hecho aquí que llega después del cifrado no se lleva al `note.md` cifrado (copia de
     conflicto; `encryptionCrossing.test.ts` lo fija).
   - **Quien quita la contraseña** (el orden inverso al de cifrar): mientras su `note.md` en claro no haya
     subido —su base sigue siendo la cifrada—, las secciones de esa nota no suben (`awaitsDecryptedAnchor`,
     `'held'`, GitHub y Cloud); en cuanto sube el `note.md`, salen las retenidas (`sendHeldFiles`, desde
     `deletePlainSections`). Si no, con un corte de red en la subida del `note.md`, las secciones llegarían
     antes, quien cifró las tomaría por sueltas y la nota descifrada quedaría vacía, con su texto en copias. El
     `noteflow push` del CLI (que no descifra, pero sube lo que la app dejó en disco) hace lo mismo
     (`decryptedFolders`): el `note.md` de esa nota primero y el resto solo si subió. La recuperación de una
     suelta (`recoverSectionOfEncryptedNote`) lee la sección **antes** que el `note.md` de allí: con ese orden,
     un `note.md` aún cifrado garantiza que la sección no es de un descifrado.
   - **Límite: la estructura cede ante el cifrado.** El motor de sync no tiene la contraseña (vive en el
     editor), así que no puede meter en el cifrado lo que cambió allí de las secciones: una sección **nueva**
     de allí va a una copia sin cifrar (su texto no se pierde; con su nombre si el `note.md` en claro que la
     listaba se leyó al subir el cifrado, si no «Note»), y un **renombre o un cambio de orden** de
     secciones hecho allí se pierde sin copia ni aviso. Solo los campos en claro (título, etiquetas, grupo…)
     se llevan. El oráculo del arnés acepta la sección en una copia si la copia la lista con su id o su nombre
     (`encryptionCrossing.test.ts`, «F3-2» y «F5»).
   - **CLI:** no toca una nota cifrada aquí que aún no ha subido, ni en Cloud (`cloudApplyThreeWay`) ni en
     el `noteflow pull` de GitHub (antes le aplicaba la regla histórica de `updated:` y pisaba el cifrado);
     tampoco escribe en disco una sección suelta junto a un `note.md` cifrado.

#### Metadatos de raíz con base (P1)

`groups.json`, `folders.json`, `note-order.json`, `section-colors.json`, `templates.json`,
`snippets.json`, `ui-settings.json`:
- **Base y tres vías en los dos backends.** GitHub los condiciona desde la etapa 4 y Cloud desde P1: la
  base va en el almacén compartido (sha, o `seq` + hash, y su texto), la subida va condicionada a ella
  (sin base, en Cloud, `p_base_seq = 0`) y un cambio de los dos lados se fusiona con `mergeMetadata`
  (`electron/metadataMerge.ts`, generado en el CLI): por `id` en los arrays de entradas, por clave en los
  mapas, `note-order.json` por contexto; de un choque real gana el remoto, y una edición gana a un
  borrado. Una entrada borrada en un lado no resucita.
- **Decisión de una fila** (`planCloudMetadataRow` en Cloud, `planGithubMetadataPull` en los dos;
  `electron/githubMetadata.ts`, espejos en el CLI): fila no más nueva que la base → nada (un eco propio);
  igual al disco o versión propia (`sent`) → base; con base y editado aquí → tres vías con el texto de la
  base; base sin texto y fichero distinto de ella: con una subida pendiente, unión **ganando lo local** en
  los choques; con el almacén restaurado, aplazar (hasta `METADATA_DEFER_PULLS` = 3 pulls, luego la regla
  sin base); si no, la regla sin base. **Sin base**: el primer reconcile de siempre (copia de lo local en
  los backups de metadatos y unión por `id` prefiriendo el remoto), salvo que haya una subida pendiente
  (una edición de antes de tener bases): unión ganando lo local. Cuando lo local gana un choque sin texto
  de base, o se pierde un reordenado remoto, la versión remota se guarda también en los backups
  (`<fichero>.remote.json`): `userData/github-metadata-backups/<ISO>/`,
  `userData/cloud-metadata-backups/<ISO>/` o los del dir de ajustes del CLI.
- **Lo que otro proceso cambió** (el CLI sin red, un editor) y no está en camino lo sube el pull de la
  app sobre su base, en los dos backends; el pull de GitHub del CLI lo deja para el `push` (lo avisa).
- **Escrituras.** Los comandos `group create/delete` y `folder create/rename/delete` del CLI suben **al
  momento** (`syncMetadataWrite`; antes solo escribían el disco) y, si no pueden, lo dejan pendiente con
  `run 'noteflow push' to retry`; leen, cambian y escriben bajo el lock de cada fichero
  (`withMetadataFiles`), de forma atómica. La app escribe `groups.json`, `folders.json` y `note-order.json`
  con `writeRootMetadata` (`main.ts`): atómico, bajo el lock del fichero (espera asíncrona en orden, hasta
  10 s; si sigue ocupado, escribe sin él y lo avisa en consola) y apuntando el hash para el watcher.
- **El watcher distingue el eco por contenido** (`groupsMetadataChanged`, `notesWatchFilter.ts`): una
  escritura del CLI en esos tres ficheros siempre llega al renderer (`groups-updated`), por pronto que caiga
  tras un guardado de la app; antes una ventana ciega de 1,5 s la tiraba y la siguiente acción de grupos de
  la app la deshacía.

#### Coordinación de la app y el CLI en el mismo equipo

- **Lock de nota.** La app toma el lock por carpeta (`withNoteLockNow`/`takeNoteLock` de `diskBases.ts`,
  sobre `agentLock.ts`) en la parte síncrona de cada pull y fusión, **sin esperar**: ocupado → la carpeta
  queda para el siguiente ciclo (`incomplete`; en Cloud, al retry set). Una carpeta nueva en local (un primer
  pull de miles) no lo toma: se recomprueba antes de escribir. El CLI lo toma al leer una nota
  (`snapNote`), al escribirla y al asentar el disco tras subir (`settleNoteWrite`).
- **Un pull a la vez en la app**, por backend (`runningPull`/`queuedPull`: el manual o el de conflicto que
  llega mientras corre otro espera a que acabe, y quien pida entretanto comparte el siguiente). Cada 25
  carpetas el pull cede el turno al bucle de eventos (`setImmediate`): un pull de GitHub de 300 notas sin
  cambios bloquea ~10 ms (`tests/sync/pullCost.test.ts` lo vigila por llamadas a disco).
- **Envíos en curso del CLI** (`<agent-locks>/<carpeta>.<token>.sending`, `{pid, host, at, files,
  unsent?}`): cada comando que escribe una nota lo crea antes de escribir y lo quita al acabar su sync. No es
  un lock (nadie espera): la app no sube en vivo esos ficheros mientras tanto (`cliSending` → `retry`), y
  `noteflow push` y los demás comandos no los drenan por él. Caduca a los 5 min o si su proceso murió.
- **Diario del CLI que lee la app:** `cliPendingDirDeletes` (borrados de nota que `noteflow delete` dejó a
  medias): el pull de la app no vuelve a bajar esa carpeta mientras el remoto siga **exactamente** en las
  versiones que el CLI borra (`cliDeletionStands`); con cualquier otra versión allí, alguien la escribió
  después: la edición gana y la nota vuelve. `cliCloudPending`: la puesta al día de Cloud no sube un fichero
  conservado sobre una lápida cuya subida tiene pendiente el CLI, y el pull conserva lo que el CLI no ha
  subido (`applyRowKeepingUnsent`). Las subidas
  pendientes del CLI (`cliCloudPending`, `cliGithubPending`) las toma el drenaje del diario de la app (arriba,
  § "El diario de pendientes"). El owner/repo de `cli-github-state.json` se compara sin distinguir
  mayúsculas, como la clave del almacén.
- **Diario de la app que lee el CLI:** `desktopPendingOps`. Lo usan `cloudFilesToUpload` (qué sube el CLI a
  Cloud) y `touch`, y el **pull de GitHub del CLI** no vuelve a bajar una carpeta que la app borró aquí y cuyo
  `deleteDir` sigue pendiente (no `stale`), mientras GitHub la tenga sin cambios desde la base o en las
  versiones que la app borró (`op.disk`; `remoteDirChangesSinceBase`). Es el espejo de `cliPendingDirDeletes`.
  Si la app no vuelve a abrirse, esa nota queda oculta en este disco mientras GitHub siga igual (lo pretendido,
  como el borrado a medias del CLI para la app). `desktopPendingOps` comprueba el dir de notas pero no el repo.
  El pull de Cloud del CLI no lo necesita: es incremental por `seq`, y una fila nueva de la nota es una
  edición que gana al borrado (salvo la primera reconciliación del CLI, que lo lista todo).
- **Catch-up en vivo** (abajo): ya no depende de que el CLI sincronice solo; con la base compartida, lo que
  el CLI ya subió es igual a su base y no sube otra vez.

#### Las escrituras del CLI

Cada comando del CLI sube **solo los ficheros que escribió** y, si el remoto se movió, rehace su
operación sobre la versión de allí (ítem a ítem, campo a campo, o la operación de la tarea); después asienta
el disco bajo el lock de la nota sin pisar lo que la app escribió entretanto. Ciclo, reglas y mensajes en
`patterns.md` § CLI "Escrituras del CLI: NoteWrite".

#### Lo que es distinto a propósito

- **App y CLI:**
  - Reversión A → B → A con una versión enviada sin respuesta: la app adopta con la ventana de fechas del
    commit; el CLI no adopta nunca (arriba, `sent`).
  - El pull de GitHub del CLI no aplica borrados remotos (avisa); el de la app sí, con la regla de las bases.
  - Lo pendiente del otro: la app toma en cada ciclo las subidas pendientes del CLI; el CLI solo sube lo
    pendiente de la app con `noteflow push`. Los dos respetan el borrado de nota pendiente del otro.
  - El CLI añade los borrados de sección a la escritura en vez de retener el `note.md` (mismo efecto:
    borrado primero).
  - Esperas: la app espera 60 ms el lock del almacén y nunca el de una nota (salta la carpeta); el CLI, 30 s
    y 10 s (y falla sin escribir).
  - Solo el CLI: `goneThere`, el borrado de nota apuntado antes de borrar, los `.sending`, el claim de una
    tarea confirmado leyendo el remoto.
- **GitHub y Cloud:**
  - GitHub mantiene el camino histórico de la carpeta sin base (LWW por `updated:` del `note.md`); Cloud,
    las ramas sin base de ancla y el bootstrap de bases por contenido.
  - Cloud borra con lápidas y resucita subiendo encima de ellas; GitHub, por ausencia del tree con la regla
    de las bases y aplazando una carpeta que el tree trae a medias (60 s sin cambios → vuelve a subir lo que
    falta).
  - Textos de base: GitHub puede pedir el blob por sha; Cloud solo tiene los guardados.
  - `dropsLiveSection` (fast-forward) y el corte tras fallar el DELETE de `note.md` son de GitHub; la
    reposición de secciones de una nota repuesta a mitad de su borrado es igual en los dos.
  - `agent.md` sin base sube con `p_base_seq = 0` solo en Cloud (en GitHub una subida sin base ya no pisa un
    fichero que existe).

#### Lo que queda sin cubrir

- **Casos fijados abiertos** (`tests/sync/fullCases.test.ts`, `KNOWN`): `table-two-way-without-a-base` (Cloud: tabla sin base entera a un
  bloque ⚠️), `ask-half-up-then-finished-elsewhere` (un `ask` cuya línea subió y cuyo bloque espera, con
  la tarea cerrada en otra máquina: error sin poder deshacer la línea) y
  `fail-held-while-this-computer-dismisses` («Synced» de más).
- `restore()` del CLI (reponer una nota borrada en el remoto) sube sin `sent`: a lo sumo un bloque ⚠️ de
  más.
- El coste de mover una base (reescribe el `state.json` entero).
- Metadatos: entre una escritura del CLI y la recarga del renderer quedan ~150 ms + IPC en los que una
  acción de grupos de la app parte del array viejo; el pull de metadatos de GitHub de la app escribe sin
  lock ni atomicidad; `writeRootMetadata` escribe sin lock si sigue ocupado a los 10 s.
- Un CLI anterior a 2.27.0 que reclame una tarea cuyo bloque ya lleva `claim` deja una identidad mezclada
  (`note-format.md` § `claim`); con CLIs viejos no hay dos agentes, pero esa identidad no sirve.
- Casos sin estado o compartidos aplazados por decisión del usuario: configuración de solo lectura,
  contenedor sin estado, dir de notas en red, dos usuarios del sistema sobre el mismo dir.
- **El móvil** (`yagoid/noteflow-mobile`) portó el motor nuevo en `ca61aa9` (2026-12-02): fusión por ítems
  (`sectionMerge`/`anchorMerge` literales; `mergeDifferential.test.ts` comprueba que su `mergeSectionText` da
  lo mismo que la de la app) en Cloud y GitHub; en GitHub fusiona fichero a fichero en vez de la copia de
  nota entera (con base por sha; sin base, copia solo si la fusión perdería un campo local); `note.md` campo a
  campo; `keepAliveSections` y marcas `revived` persistidas; subidas retenidas; borra la sección antes que
  el `note.md` que la quita; no borra ni resube secciones en claro junto a un cifrado hecho en otro
  dispositivo; y alinea `agent.md` tras cada fusión (paso 3b). Las bases compartidas por disco no le
  aplican (no tiene un CLI al lado). Móviles sin actualizar siguen con el motor viejo
  (fusión por líneas, copia de nota entera en GitHub, `note.md` antes que el borrado del fichero).
- No probado: la app Electron real con procesos reales del CLI y el lock ocupado (los tests lo simulan en
  el mismo proceso), y la prueba real con la cuenta de pruebas tras P1–P3.

#### Pruebas: el arnés de sync (`tests/sync/`)

- **Qué es:** procesos simulados con su disco, reloj y red (compuertas y fallos por petición, cortes de
  disco), GitHub y Cloud simulados, un PC = el motor real de la app + el CLI real por `main()` sobre el
  mismo disco, y dos modelos del móvil: `MobileNew` (`harness/mobileNew.ts`, el móvil de hoy, con el motor
  del escritorio; **por defecto**) y `Mobile` (`harness/mobile.ts`, el motor viejo, solo donde un test pide
  `phone: 'old'` para reproducir un móvil sin actualizar y su orden de escrituras). Las firmas de marcas o
  copias de conflicto que deja el móvil acaban en `phone-new` o `phone-old`. Un oráculo comprueba tras cada
  secuencia que nada que nadie borró a propósito se pierde, que no hay resurrecciones, duplicados,
  secciones sin listar, «Synced» falsos ni pendientes en reposo, y que GitHub y Cloud acaban igual.
- **Corto** (con `npm test`): casos fijos (`cases.test.ts`, `fullCases.test.ts` con su `KNOWN`: al
  arreglarse uno su test falla hasta poner `[]`), semillas fijadas, procesos reales del CLI
  (`cliProcesses.test.ts`, contra un servidor local), coste del pull (`pullCost.test.ts`), almacén de bases
  (`baseStore.test.ts`, `sharedBases*.test.ts`, también con estados reales de versiones anteriores).
- **Largo:** `npm run test:sync:long -- --seeds N --from S --jobs 8 [--gen classic|full]
  [--phone new|old|mix|none] [--strict]` (`scripts/sync-fuzz.cjs`; informe en el temporal; `--phone` por
  defecto `new`, `mix` = viejo y nuevo a medias por semilla). `--strict` falla también con una diferencia
  entre GitHub y Cloud.

#### Límites conocidos (auditoría de sync, diseño B, diciembre de 2026)

Esta sección resume lo que la auditoría midió y **decidió no arreglar**. El criterio fue arreglar lo real que es viable que ocurra en el uso normal (1–2 PCs, agentes con el CLI en el mismo PC, móvil, GitHub o Cloud). Lo que queda necesita coincidencias de milisegundos, perder el estado de sync o choques concurrentes poco frecuentes. Cada caso está fijado como test en `tests/sync/clasif-c{1,2,3}.test.ts` con la firma de hoy: si un cambio lo arregla, el test lo dice. Las cifras de medida están al final.

**Pueden perder un cambio o duplicar una línea (viabilidad baja)**
- **Fusión sin base tras perder el estado de sync (Cloud).** Se funde a dos vías y la copia vieja local de líneas que solo cambió otro dispositivo puede ganar: marcadores, casillas, orden, tablas o un claim de agente. GitHub recupera la base del blob y lo hace mejor. Los dos conservan el texto.
- **Mover una línea en un lado y escribir en ella en el otro.** Quedan dos copias sin marcas (el «duplicado silencioso» del emparejado por posición).
- **Editar una línea que en el remoto ya está dentro de un bloque ⚠️.** Puede quedar un bloque dentro de otro.
- **Un `task dismiss` retenido mientras otro dispositivo termina y reempieza otra tarea de la sección (GitHub).** La app sube luego la tarea en `review` encima del claim nuevo.
- **Renombrar un grupo justo entre que `noteflow pull` escribe `groups.json` y guarda sus bases.** El nombre nuevo queda solo en la copia de seguridad.

**Estructura a medias (viabilidad baja; el texto se conserva)**
- **Un borrado de nota que pierde contra una edición** puede dejar a medias el cambio de estructura propio: una sección listada sin fichero, o un fichero sin listar.
- **Un comando del CLI en vuelo mientras el mismo PC borra la nota o la sección.** Puede quedar media nota.
- **El borrado de nota del CLI de Cloud** no repone las secciones si `note.md` vuelve a mitad (la app y el CLI de GitHub sí).
- **GitHub: la nota borrada vuelve** en casos de borrado a medias por la red, dos escrituras del CLI a la vez o un listado atrasado. También si un `note.md` que solo cambió de fecha compite con el borrado (Cloud lo hace bien).

**Cifrado**
- **La estructura cede ante el cifrado.** Véase la regla 7 de arriba. Un renombre o un cambio de orden hecho en otro dispositivo mientras se cifra se pierde sin aviso. Las secciones en claro editadas o creadas durante el cruce van a una «copia sin cifrar». La copia lleva el nombre de la sección si quien cifra la leyó antes de subir el cifrado; si no, se llama «Note».
- **Quien cifra lee las secciones nuevas de allí antes de subir el cifrado.** Hay dos casos en los que, si otro dispositivo borra esa sección justo después de llegar el cifrado, su texto puede perderse (viabilidad baja; antes de este arreglo pasaba siempre):
  - **Falla esa lectura por red.** El cifrado sube igual y la sección solo se recupera en el pull siguiente. En GitHub, `getRemoteFile` se traga el error; en Cloud, la lectura devuelve `[]`.
  - **Se pierde la respuesta de la subida cifrada.** Lo leído se descarta.
- **GitHub: `noteflow push` deshace un cifrado de la app que aún no ha subido** si el `note.md` remoto cambió, aunque solo sea el título. Escribe en disco la versión en claro y manda el cifrado a una copia de conflicto. El guardián de `noteflow pull` no cubre `push`. Cloud no lo hace. No se pierde texto, pero la nota queda en claro hasta que se vuelve a cifrar. Viabilidad media-baja: hace falta un `noteflow push` justo en la ventana entre cifrar y subir.
- **Móvil sin actualizar:** si el cifrado le llega antes que su propio `note.md`, un móvil anterior a `ca61aa9` puede borrar del remoto una sección suya ya subida antes de que quien cifra la recupere. El móvil de hoy ya no borra en el remoto secciones en claro junto a un cifrado que no hizo él.

**Tareas de agentes y mensajes del CLI (cosmético o de contabilidad)**
- **`report` y `ask` concurrentes en el mismo PC sobre la misma tarea:** uno de los dos puede pisar al otro.
- **Un `task start` rechazado** sobre una línea que ya estaba `running` sin bloque.
- **El CLI dice «Synced» en casos en los que lo suyo llega más tarde** con la subida de la app, o en los que la sección se borró mientras el comando esperaba.
- **Un `section delete` rechazado** deja un pendiente rancio que se limpia con `pull`+`push`.
- **CLI de Cloud:** tras un borrado de nota rechazado, vuelve a subir ficheros sin cambios (versiones de más).
- **Lo que la app deja pendiente** solo lo termina `noteflow push`. Una nota con un borrado pendiente de la app queda oculta en el CLI hasta abrir la app.

**Móvil**
Lo que el arnés pedía a la app móvil (`keepAliveSections`, `revived` y `ownSectionDeletions`; el paso 3b; la
fusión por ítems con `mergeAgentDoc`/`agentClaimId`; no volver a subir en claro una sección junto a una nota
cifrada) lo portó el móvil en `ca61aa9` (ver «El móvil» arriba). El arnés lo modela por defecto
(`MobileNew`); los fallos que solo daba el motor viejo quedan para móviles sin actualizar. Ojo: `MobileNew` es
un modelo propio y pequeño del diseño, no el código del móvil, y se queda corto respecto a lo portado: no tiene
`keepAliveSections` ni marcas `revived`, ni el paso 3b (`agentDocWithLineStates`). Una firma `phone-new` en
torno a borrados de sección o a `agent.md` puede ser un límite del modelo; antes de darla por fallo del móvil
real, contrástala con su código.

**Medida (campaña de 10.000 semillas, generador `full`, sobre el código final)**
- Cuántas secuencias violan algún invariante: 0,7–1,4 % según backend y móvil.
- La mayoría son choques reales en los que el sistema conserva los dos lados, pero el oráculo exige más.
- Lo que solo convergía con `pull`+`push` manual bajó de 150–470 a 19–43 secuencias por variante.
- No todas las firmas de la última campaña están clasificadas.

Para medirlo de nuevo: § «Pruebas: el arnés de sync» (`npm run test:sync:long -- --gen full --phone none|new`;
`new` es el móvil de hoy y el valor por defecto).

### Catch-up en vivo de cambios externos (el CLI con la app abierta)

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
  en su diario lo sube además el drenaje de cada ciclo (§ "El diario de pendientes"), sin depender del
  watcher: con la app cerrada cuando falló el comando, en Linux con una nota nueva, tras el tope de reintentos
  o con un `note.md` que solo cambió de fecha.
- **Límites:** (1) los **borrados** hechos por otro proceso (una sección borrada, `agent.md` quitado) no
  se propagan en vivo — la reescritura de `note.md` sí sube, y el borrado lo hace entonces la regla «borrar
  primero» (§ "La edición gana al borrado"). (2) Los **json de la raíz** escritos por otro proceso no entran
  aquí: recargan (`groups-updated`) y, si siguen distintos de su base, los sube el siguiente pull de la app;
  los comandos `group …`/`folder …` del CLI ya suben solos. (3) Los guardados de nota no ciegan la carpeta
  (el watcher compara contenido; ver `patterns.md` § "fs.watch de cambios externos"), pero un cambio externo
  dentro de la ventana de 1,5 s de los otros escritores de la app (borrar, importar, archivar, `agent.md`
  propio) se ignora (ni recarga ni sube); sube en el siguiente cambio externo o en el catch-up del próximo
  arranque. (4) El latido local de `noteflow run` (cada 5 min solo `lastSignal` en `agent.md`,
  `patterns.md` § CLI) es un cambio externo más: la app lo sube, así que `agent.md` sube cada ~5 min en vez
  de cada 10 mientras corre un agente. (5) **Linux:** no hay `fs.watch` recursivo; el watcher de una
  carpeta de nota recién creada (p. ej. por el CLI) se monta ~200 ms después del evento de la raíz
  (`refreshDirWatchers` en `main.ts`), así que las primeras escrituras de esa nota nueva pueden escaparse
  del catch-up en vivo: suben en el siguiente arranque de la app o con el siguiente guardado/cambio externo
  de la nota. (6) Cloud contra un servidor **sin la migración 0014** (filas sin `seq` ⇒ el pull no registra
  base): cada fichero que baja un pull sale "sin base" en el watcher y se vuelve a subir una vez.

### `agent.md` en el sync (tareas para agentes)

> «Run en otro equipo» (2026-12-02): la petición firmada viaja en el bloque de la tarea de `agent.md`
> (`runOn`/`runVia`/`runAt`/`runSig`, `note-format.md`), así que llega igual por GitHub y por Cloud, sin
> nada propio de ningún backend; el anfitrión mira tras cada pull. Con un anfitrión activo y GitHub, el
> autosync sin foco baja de 5 min a 60 s (`githubAutoSyncDelayMs`); Cloud no lo necesita (Realtime).
> Detalle: `patterns.md` § "Tareas con agentes: ejecutar desde otro dispositivo".

`agent.md` es el fichero **reservado** de una carpeta de nota con los informes de las tareas encargadas a
agentes (`note-format.md` § "Tareas para agentes"). Lo escriben sobre todo **otras máquinas** (el CLI de
un agente). **No es una sección**: ningún `note.md` lo lista. Sube y baja como un fichero de sección
porque los dos backends enumeran `<dir>/*.md` (`listLocalSyncPaths`, `flushPendingLocalChanges`,
`readLocalNoteFiles`, el espejo) y los planificadores trabajan por fichero. Lo específico — **toda
excepción cortocircuita por nombre** (`isAgentFilePath` / `AGENT_MD`, `electron/agentTasks.ts`): una nota
sin `agent.md` se sincroniza exactamente igual que antes. Espejo de las reglas del CLI (`patterns.md`
§ CLI). Tests: `tests/electron/agentTasksSync.test.ts` (planificadores puros).

- **Nunca entra en el índice.** `mergeAnchorTexts` (y su `withKeptSections`) / `relistAnchorSections` solo
  añaden entradas que **ya lista** alguno de los dos anchors: aunque `agent.md` esté en disco, "conservado
  local" o "restaurado", no aparece en `sections:` (fijado con tests). El lector tampoco lo sintetiza como
  sección (`note-format.md`).
- **Sube** con `schedulePush('<dir>/agent.md')` cuando main lo escribe (`agent-tasks:dismiss` /
  `maintain`, vía `writeAgentFile` de `electron/agentTasksFile.ts`), y en los catch-ups como cualquier
  `.md`.
- **Un `agent.md` (o una sección) que escribió otro proceso** — el CLI de un agente en esta máquina —
  sube con el **catch-up en vivo** (§ "Catch-up en vivo de cambios externos", arriba) unos segundos
  después, si el sync de la app está activo y difiere de su base (lo que el CLI ya subió es igual a su
  base, que es la misma para los dos; lo que un comando está enviando espera a que acabe). Sin base
  (`agent.md` nuevo) sube igual: no depende de la compuerta de carpeta. Con la app
  **cerrada**, lo sube el catch-up de después del primer pull al arrancar (`flushPendingLocalChanges`):
  con base, si difiere de ella; sin base, solo si el `updated` de `note.md` es posterior al último sync
  (un cambio que solo toca `agent.md` no abre esa compuerta: espera a la siguiente escritura de la nota).
  Hasta el 2026-11-21 no había catch-up en vivo, y este punto decía que «el estado de la tarea sí viaja
  (va en la línea)»: era falso con la app abierta — la línea `🤖id:running` que escribió el CLI se quedaba
  en local, y el servidor seguía en `queued` hasta reiniciar la app.
- **Pull de GitHub:**
  - *Refresco de la misma versión* (`planSectionRefresh`): `agent.md` se trata como **listado** aunque el
    anchor no lo liste (el filtro `isListedLocally` existe para no bajar secciones huérfanas de otra
    migración). Sin eso, un `agent.md` subido aparte (commit propio) no bajaba nunca mientras el anchor
    estuviera ya reconciliado.
  - *Carpeta entera* — los dos bucles que borran los `.md` locales que GitHub no tiene
    (`resolveRemoteDirConflict`, camino histórico, y el pull normal): un `agent.md` local **se queda**
    salvo que se hubiera **borrado allí** (`agentFileDeletedRemotely`: tenía base —sha cacheado— y el
    local no ha cambiado desde ella). En el camino de conflicto, además, se vuelve a subir
    (`schedulePushUnguarded`: sus ops se acaban de completar con las de la carpeta). En el pull normal no
    se sube desde ahí (ese camino también corre con GitHub como espejo de Cloud): lo sube su op pendiente
    o su siguiente escritura.
  - *Fusión de un conflicto* (`planGithubDirMerge`): `agent.md` se fusiona **por bloques** (`mergeAgentDoc`,
    `electron/sectionMerge.ts`: bloque a bloque por id y clave a clave, nunca con marcas ⚠️) — no línea a
    línea como una sección (eso era antes de la fusión por ítems).
    **Borrado en GitHub y cambiado aquí** → se queda y vuelve a subir (la edición gana, como con una
    sección; `agent.md` nunca se lista en el `note.md`). Borrado en GitHub y sin tocar aquí → se borra.
    Borrado aquí y cambiado en GitHub → vuelve la versión remota.
  - *Camino histórico (no fusionable)*: `agent.md` no cuenta como candidato a copia de conflicto.
- **El estado de un bloque es el de su línea, también al fusionar** (2026-11-26). La línea y el bloque se
  fusionan cada uno por su lado (la sección con su base; `agent.md` con la suya, que a menudo no existe: un
  bloque que un comando creó reflejando una línea vieja no tiene base), así que la fusión de `agent.md` podía
  quedarse con el `state` de un bloque viejo mientras la línea decía otro. Dos sitios, dos reglas:
  - **Fusión de una carpeta** (paso 3b de `planThreeWayDir`: pull de Cloud y fusión de GitHub, app y CLI):
    termina con `agentDocWithLineStates` (`electron/agentTasks.ts`, espejo en `src/lib/` y en el CLI): cada
    bloque toma el estado de la **primera línea de tarea** que lleva su id en las secciones con las que acaba
    la carpeta (la misma regla que `reconcileAgentBlocks` aplica al escribir); un bloque sin línea conserva el
    suyo. Aquí las secciones ya son las fusionadas (lo local sin subir incluido). Si eso cambia `agent.md`, se
    escribe y sube. **No reescribe** un `agent.md` con marcas `> ⚠` o con un id en dos bloques (lo que dejaba la
    fusión por líneas del móvil viejo o de un cliente anterior): `parseAgentDoc` se queda con el primer
    gemelo y la reescritura perdería el informe del otro — y lo subiría a todos.
  - **Pull de GitHub de la app que escribe una carpeta tal cual** (sin fusionar: la de GitHub más nueva, la
    puesta al día de secciones de la misma versión, el fast-forward y el camino histórico): termina con el
    mismo paso (`alignPulledAgentDoc`, bajo el lock de la nota) y sube lo que cambie sobre la versión recién
    bajada, como hace el pull de Cloud, que pasa todas las carpetas por `planThreeWayDir`. Así un `agent.md`
    desalineado con sus líneas que trae el pull (un escritor sin el paso 3b: el móvil, una edición en
    github.com, un `agent.md` viejo que subió un comando) se repara también en GitHub (F2, 2026-11-27). El
    pull de GitHub del CLI ya lo hacía: toda carpeta que cambió en GitHub pasa por la fusión
    (`planGithubPullDir` → `merge`), sin subirlo (lo sube el siguiente `noteflow push`).
  - **Subida de una escritura del CLI** (`planNoteWrite`): **no** usa `agentDocWithLineStates`. Allí las
    secciones que el comando no toca son las del remoto, que pueden no llevar un cambio local aún sin subir
    (la app acaba de marcar otra tarea): copiar su estado **revertiría** ese cambio (66041). Regla de tres
    vías, como la de la línea: un bloque toma el estado de la línea remota **solo si el remoto cambió esa línea
    desde la base y este lado no**; si la cambió este lado, se queda el del bloque. Fijado en
    `tests/cli/agentTasks.test.ts` («keeps its block state … (66041)»).
- **Un `agent.md` sin base que difiere del remoto se fusiona, nunca se elige por fechas** (2026-11-26):
  en `planThreeWayDir`, la regla histórica sin base (`planLegacySection`: el `updated` local más nuevo →
  `keep`) dejaba el local en pie y su subida sin base pisaba la fila del servidor por la regla de fechas
  (perdía el `startedAt`/`machine` de un claim de otra máquina). Para `agent.md`, `keep` sin base pasa a
  `conflict`: los bloques de los dos (`mergeAgentDoc(null, …)`) y sube sobre el `seq` del remoto. Y en la
  **subida** (Cloud, app y CLI: `uploadFileRow` / `cloudPushFile`) un `agent.md` sin base va con
  `baseSeq` 0 («que no haya ninguno»), no con `null` (regla de fechas): si allí ya hay uno, sale `stale` y el
  pull lo fusiona bloque a bloque (revisión 2 de P3). Si lo que hay es una **lápida** (se descartaron todas
  las tareas de la nota), sube encima, sobre su `seq` (`settleAgentOverTombstone`; en el CLI,
  `cloudPushFile`), y `planThreeWayDir` da a un fichero local que gana a una lápida (`keep-local`) la `seq`
  de la lápida como base **aunque no tuviera base** (revisión 3 de P3: antes se quedaba sin base y la
  subida con 0 se rechazaba para siempre).
- **Dos claims de una tarea en una fusión: gana uno entero** (`mergeAgentDoc`, revisión 2 de P3): si los dos
  lados cambiaron el claim del bloque desde la base (su identidad, `agentClaimId`: token `claim` + `machine`,
  o `startedAt` + `machine` en bloques sin token o con un token que ya no casa con ellos), las claves del claim (`CLAIM_KEYS`: `startedAt`, `machine`, `cwd`,
  `claim`, `agent`, `model`, `effort`, `run`, `desktopSession`, `gitBranch`, `gitStartHead`) salen todas del
  que empezó más tarde (a igualdad, el token mayor) — igual en la app, el CLI y cualquier orden de los lados.
  La máquina que pierde lo ve al confirmar su claim leyendo el remoto (`patterns.md` § CLI) y no trabaja.
- **Pull de Cloud:**
  - Tres vías (`planThreeWayDir`): `agent.md` con `mergeAgentDoc`, las secciones con `mergeSectionText`. Si su fusión **falla** (nota cifrada, error
    del merge) el planificador pide copia de `agent.md`; `reconcileDirThreeWay` la filtra
    (`userFacingSectionFiles`): **la versión local de `agent.md` se pisa con la del servidor, sin copia**
    (se acepta: el estado de cada tarea vive en su línea; lo que se pierde es el informe/progreso local no
    subido de ese fichero).
  - Caminos sin base (carpeta entera más nueva / sección a sección): un `agent.md` con subida pendiente no
    dispara por sí solo una copia de conflicto de la carpeta (`preserveConflictCopy` lo saca de los
    candidatos).
  - Cloud no borra ficheros locales "que el remoto no tiene": solo aplica tombstones, así que un
    `agent.md` aún sin subir nunca corre peligro ahí.
- **Conflictos solo en `agent.md`: no se anuncian.** El aviso "merged with conflicts" (GitHub:
  `mergeGithubConflictDir`; Cloud: `reconcileDirThreeWay`) se calcula con `userFacingSectionFiles`: si el
  único fichero con marcas `> ⚠` es `agent.md`, no hay aviso (el usuario no ve ese fichero). El lector
  las resuelve solo y de forma determinista (`parseAgentDoc`: clave repetida → gana la última, la versión
  ya sincronizada) y se limpian en la siguiente escritura canónica (CLI, o `agent-tasks:maintain`).
- **Borrado remoto — nunca a ciegas** (otra máquina puede haber subido un `agent.md` con más bloques). Es la
  regla de todo fichero de nota desde las etapas 1 y P2, no algo propio de `agent.md`:
  - **Cloud** (`removeRemoteNoteFile` → `deleteRowIfHeldHere`, para secciones y `agent.md`, desde
    `scheduleDelete` y desde el drenaje del journal): solo se borra una fila que este disco tuvo
    (`deletableRow`: la de la `seq` de la base, una con el contenido de la base o de lo que el disco tenía
    al borrar — `SyncJournalOp.disk` —, o una versión propia), con compare-and-swap sobre su `seq`
    (`PATCH files?path_key=eq.<k>&seq=eq.<seq>` con `Prefer: return=representation`; mismo fallback 403 →
    `DELETE` físico **con la misma condición** y las mismas reglas de entitlement, `planRemoteDelete`).
    Borrada → se olvida la base (el nombre puede volver). Si el fichero volvió a este disco, o allí hay otra
    versión → `changed`: no se borra nada y la op queda `stale` (`remoteEditBeatsDelete`) hasta que el pull
    trae esa versión.
  - Para que un borrado pendiente no esconda la fila que no pudo borrar: en el pull, si hay un `delete`
    pendiente de `agent.md` y llega una fila suya que el borrado condicionado no habría podido quitar
    (`agentDeleteYieldsToRow`: tombstone, sin base, o `seq` mayor que la base), la op **se retira** y la
    fila se aplica como cualquiera — una edición remota gana a un borrado local.
  - **GitHub**: `planConditionalDelete` — se borra si GitHub sigue en la base o en lo que el disco tenía
    al borrar; si no (cambió allí, o la base es desconocida y no es lo que había aquí) la op queda `stale` y
    el pull restaura la versión remota.
- **Espejo a GitHub con Cloud activo** (`mirrorPlan.ts`): `agent.md` es un fichero más de la carpeta — se
  sube si cambió y se borra del espejo si la nota ya no lo tiene (`isMirrorDeletable`).
- **Límites conocidos:** (1) una copia de conflicto de **carpeta entera** copia `agent.md` y las secciones
  con sus marcadores → los ids quedan en dos notas (el CLI lo detecta: `patterns.md` "Id repetido").
  (2) Cloud, nota **nueva** en este dispositivo cuyo `agent.md` llegó en un pull anterior al de su anchor
  (carrera entre subidas de otra máquina): el pull de carpeta entera solo va a buscar las secciones
  **listadas**, así que ese `agent.md` no baja hasta su siguiente cambio remoto (no se añadió una petición
  extra por nota para no cambiar el pull de las notas sin `agent.md`). (3) GitHub: `agent.md` sigue la
  regla de la carpeta cuando no hay bases (primera conexión): *último en escribir gana* por `updated`.
  (4) Los caminos de `githubSync.ts`/`cloudSync.ts` que ejecutan estos planes (disco + red) no tienen test
  propio: están cubiertos por lectura; lo testeado son los planificadores y los helpers puros.

### La línea de una tarea de agente en la fusión, y las escrituras de `noteflow task`

Caso que lo motivó (2026-11-21): un agente hizo `task start` → `report` → `finish` con Cloud mientras la
app, abierta sobre el mismo dir de notas, sincronizaba con su propio almacén de bases; varias subidas
salieron `stale` y la fusión por líneas dejó la línea de la tarea **dos veces** entre marcas ⚠️, con lo
que `resolveAgentTask` fallaba ("Task id … is on 2 lines"). Desde la etapa 2 eso no puede pasar por la
fusión: la línea es un ítem con su marcador como atributo (§ "La fusión de una sección, por ítems"), así
que dos estados de la misma tarea dan **una** línea (el estado más avanzado si los dos lo cambiaron, el
del lado que lo cambió si solo uno), y el texto editado en un lado con el estado cambiado en el otro dan
una línea con los dos. Las reglas aparte que había para esto (`pickAgentTaskLine`, `settleAgentTaskHunk`,
`settleAgentTaskEdit`, `AGENT_STATE_RANK`) se retiraron. Y desde la etapa 7 la app y el CLI tienen una
sola base, así que una subida del CLI ya no deja a la app con una base vieja.

- **`report`/`ask`/`finish`/`fail` con el id en dos líneas** (`agentPullIfRepeated`, CLI v2.24.1): lo
  puede dejar todavía una fusión de un cliente anterior (el móvil, un CLI viejo) o una edición a mano.
  Antes de resolver la tarea, si su id está en más de una línea de **una misma nota**, hacen **un** pull
  (`agentPullFirst`: solo con backend de sync, nunca con `--no-pull`, un fallo es un aviso) — el remoto
  puede tenerla ya resuelta — y siguen con lo que deje; si sigue repetida, el error de siempre. Con el id
  en una sola línea no hacen pull. Tests: `tests/cli/agentRun.test.ts` § "the id on two lines here".
- **Las escrituras de `noteflow task`** son escrituras del CLI como las demás (ciclo NoteWrite, `patterns.md`
  § CLI): suben solo lo que escribió el comando y, si el remoto se movió, **rehacen la operación de la
  tarea** sobre la versión de allí (con sus precondiciones: si allí la tarea ya no existe o su estado no
  deja hacerla, el comando falla y deshace lo suyo). Sustituye a la «cura» de antes (`healStale` →
  `cloudHealStaleUploads`: un pull completo y un reintento), que solo existía en Cloud. La línea y su
  bloque de `agent.md` se tratan como **una** operación (§ "`agent.md` en el sync" y `patterns.md` § CLI).
- **Bases entre procesos del CLI:** todos los procesos del CLI y la app escriben el mismo almacén, cada
  movimiento condicionado a la base que el proceso vio (`flushCliCloudBases` → `applyBaseMoves`); una base
  más vieja ya no puede pisar la que otro proceso acaba de guardar (el intercalado de 2026-11-22, dos
  tareas en paralelo curando su `stale` con un pull). `refreshCliCloudBases` olvida al empezar cada
  operación las bases que el proceso leyó antes (un `noteflow run` vive horas), salvo que aún tenga cambios
  propios sin guardar.

### Notas solo-locales (`localOnly: true`) — nunca se sincronizan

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
> `patterns.md` § "Notas vinculadas") tampoco se sincroniza nunca, pero por otra vía: **no está en el dir de
> notas** (archivo del usuario + registro en `userData/linked-notes.json`), así que ningún camino de sync,
> export, import, CLI ni el watcher del dir de notas la ve, sin flags ni filtros (su grupo/carpeta también
> van en el registro local). Ni siquiera su **id** sale: `note-order:set` quita los ids `lnk:…` de
> `note-order.json` y guarda su posición en el orden local del registro (`note-order:get` lo recombina), y
> los que una build previa llegara a escribir se limpian del fichero al leerlo.

### Origen del dir de notas (`settings.syncOrigin`) — preguntar antes de mezclar remotos

**Problema que resuelve.** El dir de notas no sabía de qué remoto venía: conectar GitHub al repo A,
desconectar (`disconnectGitHub` deja las notas en disco) y conectar al repo B hacía `pullNotes` +
`pushAllNotes` y **subía las notas de A a B sin preguntar**; en NoteFlow Cloud, cerrar sesión con la
cuenta A y entrar con B (con la auto-activación de lo pagado) subía las notas de A a B. Ahora cada backend
recuerda la identidad con la que este dispositivo reconcilió el dir y, si la identidad **cambia (o el
registro está `stale`) y hay notas sincronizables en disco**, no sincroniza nada hasta que el usuario
elige.

**Dato** (`userData/settings.json`, local, nunca en el dir de notas; forma estable — la app y el CLI la
leen y escriben): `syncOrigin: { github?: { repoId?: number; owner: string; repo: string; stale?: true;
notesDir?: string }, cloud?: { userId: string; email?: string; stale?: true; notesDir?: string } }`.
- `cloud.email` = email de la cuenta al registrarla: **solo etiqueta** del diálogo, nunca se compara.
- `stale` (solo se escribe `true`; ausente = vigente): las notas en disco **ya no vienen** de ese remoto —
  el "usar solo las de…" del **otro** backend las sustituyó (ver "Cruce entre backends"). Toda adopción
  (`withSyncOrigin`) escribe el registro sin él. El CLI nunca lo escribe (solo lo lee).
- `notesDir` = el dir de notas que describe el registro (`path.resolve`, sin separador final), escrito en
  toda adopción/resolución; ausente = el **dir por defecto** (ver "Un registro por dir de notas").
`repoId` = `id` numérico de la API de GitHub (sobrevive a renombrar/transferir el repo);
se escribe siempre que se conoce — la app lo obtiene **antes** de adoptar (Device Flow: `ensureRepo`;
pull: el mismo `GET /repos/{o}/{r}` de la rama por defecto, cacheado **por repo**, sin request extra) —,
así que solo falta si ese GET falló en ese momento (el siguiente pull OK lo rellena). Readoptar el
**mismo** repo con una identidad que aún no lo trae (p. ej. para añadir el `notesDir` a un registro
anterior) **conserva el `repoId` ya guardado** (`withSyncOrigin`; el resto del registro se escribe
nuevo y `stale` nunca se conserva). También se guarda en `settings.githubSync.repoId`. **Comparación:** por `repoId` si ambos lados lo tienen; si no,
`owner/repo` sin distinguir mayúsculas. Escrituras con read-modify-write sobre el fichero, que
rechazan escribir si el fichero existe y no parsea: GitHub escribe el origen con `withSyncOrigin` dentro
de `adoptGithubOrigin` (la misma escritura que limpia `githubSync`, ver abajo); `writeSyncOriginFile`
queda exportado para los backends que solo necesiten fijar el origen (Cloud, CLI). `disconnectGitHub` **no** lo
borra: las notas en disco siguen viniendo de ese repo.

**Decisión pura** (`electron/syncOrigin.ts`, sin Electron, agnóstica del backend; tests en
`tests/electron/syncOrigin.test.ts`): `decideOrigin({ stored, next, hasLocalNotes, dirs? })` →
- con `dirs` (`{current, default}`) y el registro de **otro** dir — o sin registro fuera del dir por
  defecto → `proceed` **sin** adoptar (`foreign-dir`): nada se usa, escribe ni resetea;
- sin origen guardado → `proceed` + adoptar, **sin diálogo** (primera conexión, o instalación previa a
  esta feature con conexión viva — mismo criterio que el "Dueño desconocido" de Cloud en
  `monetization.md`);
- registro `stale` **con** notas → `ask` (con `stale: true`, **aunque la identidad coincida**); **sin**
  notas → `proceed` + adoptar (`stale-empty`, con el mismo reset del estado del remoto que `changed-empty`);
- misma identidad → `proceed` (adopta solo para refrescar un renombrado, un `repoId` o un `email` que
  faltaba o cambió, o el `notesDir` de un registro anterior a él);
- distinta **sin** notas sincronizables → `proceed` + adoptar (`changed-empty`);
- distinta **con** notas → `ask`.
"Notas sincronizables" = `listSyncedNoteDirs(notesDir)` no vacío (las `localOnly` no cuentan; las
vinculadas no están en el dir). `hasLocalNotes` es perezoso (solo se lista si la identidad cambió o el registro está `stale`) y
**fail-closed** (`hasSyncedLocalNotes`: dir ilegible o desconocido = "hay notas"; dir inexistente = no).
Helpers: `sameIdentity`, `identityLabel` (`owner/repo`; Cloud: email o userId), `identityArchiveLabel`
(`github-owner-repo` / `cloud-<8 chars del userId>`, saneado para nombre de carpeta), `readSyncOrigin`,
`getStoredIdentity`, `withSyncOrigin`, `withOriginMarkedStale`, `withSeededOrigin`,
`resolveStoredCloudOrigin` (puros sobre un objeto settings), `defaultNotesDir`, `normalizeNotesDir`,
`sameNotesDir`, `originScope`, `readSettingsStrict`, `writeSyncOriginFile`, `markSyncOriginStaleFile`.

**Un registro por dir de notas (`notesDir`).** `settings.json` lo comparten todos los dirs a los que un
proceso puede apuntar (`NOTEFLOW_NOTES_DIR`, y el CLI en Windows), pero el origen describe UN dir. Antes
de esto, un override vacío conectado a B daba `changed-empty`, adoptaba B, y el dir real —con notas de A—
veía luego "misma identidad" y sincronizaba con B sin preguntar. Regla (la aplican las dos puertas de la
app y el CLI): el registro de un backend solo cuenta si `sameNotesDir(record.notesDir ?? defaultNotesDir(),
dirActual)`. `sameNotesDir`: `path.resolve` de ambos, sin separadores finales; sin distinguir mayúsculas
en win32 y darwin, exacto en linux; **sin** `realpath`. `defaultNotesDir()` (en `syncOrigin.ts`, sin
Electron; `main.ts` lo usa para `NOTES_DIR`, así que no hay dos copias de la ruta) = linux
`~/.local/share/noteflow-notes`, resto `~/noteflow-notes`.
- Registro del dir actual → todo como siempre (y la adopción escribe `notesDir`).
- Registro de **otro** dir → no se usa ni se reescribe: `foreign-dir` (`proceed` sin adoptar, sin el reset
  de `changed-empty`, sin elección pendiente — `resolveOriginChoice`/`resolveCloudOriginChoice` →
  `not-pending`). Al volver al dir real, registro A vs conexión B con notas → `ask`.
- **Sin registro y dir actual ≠ dir por defecto** → `proceed` sin escribir: si no, un override vacío
  registraría el remoto nuevo y el dir real quedaría sin protección. En la práctica solo el dir por defecto
  tiene registros.
- `stale` solo se marca en el registro del otro backend si es del mismo dir que el `replace`; la siembra de
  Cloud desde `cloudSync.userId` al evaluar la puerta (abajo) y la de GitHub desde `githubSync` solo
  ocurren en el dir por defecto. Excepción deliberada: la siembra **previa a un reset de dueño**
  (`bindCloudSyncToAccount`) graba siempre el dueño que se va **para el dir por defecto**, también desde un
  override — allí ese registro es ajeno y no cambia nada, pero al volver al dir por defecto protege sus
  notas (peor caso, una pregunta de más; nunca una subida).
- Efecto aceptado: con override se siguen compartiendo `githubSync`/`cloudSync`/`lastSync`/journal
  (`NOTEFLOW_NOTES_DIR` no aísla los ajustes); el origen solo protege el dir al que pertenece. Las puertas
  toman el dir actual de `setNotesDir`/`initCloudSync` (antes de eso asumen el por defecto).

**La puerta de GitHub es un ESTADO derivado, no un flag** (`refreshOriginGate()` en `githubSync.ts`):
se calcula de (conexión `settings.githubSync`, `syncOrigin.github`, notas en disco, `cloudSync.enabled`,
el dir de notas)
→ `'clear' | 'ask' | 'unreadable'`. Una sola fuente de verdad, sobrevive a un reinicio sola y detecta
la conexión cambiada **por el CLI** (en Windows comparte `settings.json` y su `login` puede dejar
`githubSync` en otro repo sin pasar por la app). Se cachea en memoria y se recalcula en
`loadSyncSettings` (arranque — `main.ts` llama antes a `setNotesDir`), al final del Device Flow, al
activar/desactivar Cloud (`enableCloudSync`/`disableCloudSync`), en la resolución, en `disconnectGitHub`
y al inicio de `pullNotes`, `retrySyncJournal` (el tick drena **antes** de hacer pull) y `pushAllNotes`.
Las rutas calientes usan el valor cacheado (`originGateBlocked()`).
- **Bloqueada** (`ask` o `unreadable`): ni pull, ni push (`schedulePush`, `schedulePushUnguarded`,
  `pushPathsNow`, `pushAllNotes`), ni borrados (`scheduleDelete`/`scheduleDeleteDir`: no-op **sin
  journal** — la resolución resetea el journal), ni drain, ni espejo (`error: 'origin-choice-pending'`),
  ni `migrateRemoteToV2IfNeeded`. Chequeo **dentro del motor** (defensa en profundidad) además de los call
  sites de `main.ts`. Al pasar a bloqueada se cancelan los timers de push y `initialPullStatus` vuelve a
  `'pending'` (se queda ahí: el timeout del arranque en modo startup **no** la pone en `'failed'` si la
  causa es la puerta). Un `pullNotes` bloqueado devuelve un resultado vacío con `incomplete: true` (no
  cuenta como pull limpio para la caducidad de notas temporales). `SyncStatus.originChoice` =
  `{previous: {owner, repo}, next: {owner, repo}}` solo en `ask`; el cambio se emite por el
  `statusListener` (→ `sync:status-changed`).
- **`unreadable`** (`settings.json` existe y no parsea, **o** una adopción no se pudo escribir — EPERM,
  disco lleno, un `rename` que Windows sigue rechazando): bloquea sin diálogo y
  se reintenta en la siguiente evaluación; un error de lectura o escritura nunca "abre" la puerta (vale
  para `changed-empty` y también para `no-origin`).
- **Con NoteFlow Cloud habilitado** GitHub es espejo de solo escritura y el dueño del dir es la cuenta de
  Cloud: la puerta es `clear` y un refresco **no toca** `syncOrigin.github`. Excepción: el **Device Flow
  explícito** (conectar GitHub desde la app con Cloud activo, `adoptConnectedRepoUnderCloud`) adopta el
  repo conectado y le quita el `stale` (con reset del estado del remoto si el registro guardado era otro
  repo o estaba `stale`); un registro de otro dir no se toca.
- **El estado es de un repo (`sync-state.json` → `githubRemote`).** El CLI comparte `settings.json` en
  Windows y su `noteflow origin merge` / `login --merge` puede cambiar a la vez la conexión y
  `syncOrigin.github` **sin pasar por `adoptGithubOrigin`**: la puerta vería "misma identidad" con el
  journal (subidas/borrados pendientes) y los shas del repo ANTERIOR, y la app abierta con su `lastSync`
  viejo en memoria. Por eso `sync-state.json` lleva estampado el repo que describe (`{repoId?, owner,
  repo}`, como el `cli-github-state.json` del CLI): `persistState` lo rellena si falta (con la conexión
  viva) y completa uno del **mismo** repo según `sameIdentity` (el `repoId` que le faltaba, el
  owner/repo nuevo de un renombrado con el mismo `repoId`) — así un renombrado posterior no descarta un
  journal legítimo —, pero **nunca** relabela uno de otro repo; la adopción con reset lo escribe y la sin
  reset lo completa. Al principio de
  `refreshOriginGate` (y por tanto de `pullNotes`, `retrySyncJournal`, `pushAllNotes`),
  `ensureStateOfConnection` compara la marca con la conexión viva (`sameIdentity`) y, si no coincide,
  **descarta** el estado en el orden estricto de `adoptGithubOrigin`: (1) journal y shas vacíos con
  escritura que propaga errores (todavía marcados con el repo VIEJO, para que un fallo posterior se
  rehaga), (2) un solo read-modify-write que quita `lastSync`/`remoteFormatMigratedAt` del `githubSync`
  leído del fichero, (3) memoria: `syncSettings` recargado del disco y la marca pasa al repo vivo. Si falla
  → la puerta queda `unreadable`. Un estado **sin** marca (de una build anterior) pertenece a la conexión
  viva y se estampa al persistir. (Cloud no lo necesita: su journal va ligado a `cloudSync.userId` y
  `bindCloudSyncToAccount` lo compara con la sesión **de la app**; el CLI usa su propia sesión y estado.)
- **Adopciones `proceed` se escriben YA** (en la decisión, antes del pull): un crash a mitad no puede
  parecer luego un cambio de identidad. `changed-empty` y la resolución **resetean el estado del remoto
  anterior**: journal (`sync-state.json` — un `deleteDir` pendiente de A nunca debe ejecutarse contra B) y
  bases (el almacén de B se vacía y los demás del dir se olvidan: los shas de A no son base para B), timers
  de push, avisos de conflicto,
  `lastSync` (con el `lastSync` de B que dejó el CLI, la regla de borrado del pull **borraría** las notas
  locales que B no tiene) y `remoteFormatMigratedAt`. Todo en `adoptGithubOrigin`, **estricto** y en este
  orden: (1) `sync-state.json` se reescribe vacío (estampado con el repo nuevo) y la escritura **tiene que**
  salir bien (no usa `persistState`, que se traga el error); (2) **un solo read-modify-write** de
  `settings.json` quita `lastSync`/`remoteFormatMigratedAt` del `githubSync` **leído del fichero** y
  escribe `syncOrigin.github` a la vez (sin estado intermedio; token y claves ajenas intactos — y, en un
  `replace`, marca `syncOrigin.cloud` `stale` en esa misma escritura); (3) solo entonces
  se actualiza la memoria. Cualquier fallo (fichero ilegible o no escribible, también en el primer paso) →
  `false` → la puerta queda `unreadable` y se reintenta desde lo que diga el disco. Así el disco nunca
  tiene "origen = B" junto al journal, los shas o el `lastSync` de A. Si el paso 1 sale bien y el 2
  falla, el journal de A ya se perdió pero el origen sigue siendo A y la puerta cerrada (se rehace en el
  siguiente intento). `pullNotes` relee `syncSettings` tras evaluar la puerta (si esta adoptó dentro del
  propio pull, `lastSync`/`needsFullReconcile` ya son los reseteados, no los del remoto anterior).

**Flujo del Device Flow** (`schedulePoll`): token → `validateToken` → `ensureRepo` (devuelve el
`repoId`) → guarda `settings.githubSync` → evalúa la puerta. Si no es `clear` →
`onComplete({ ok: true, owner, repo, pendingOriginChoice: true })` **sin** pull ni push; `sync:initiate`
emite `sync:status-changed`, arranca el autosync (el tick se salta solo) y **no** lanza la migración v2.
Si es `clear`, el flujo de siempre (pull + `pushAllNotes` en segundo plano).

**Resolución** (IPC `sync:resolve-origin`, `choice: 'merge' | 'replace' | 'cancel'`; guarda de
reentrada):
- `merge` → `githubSync.resolveOriginChoice('merge')`: adopta el origen (el usuario consintió), resetea
  el estado del remoto anterior, abre la puerta, `pullNotes` y `pushAllNotes` en segundo plano (el
  connect de siempre); `main.ts` hace `broadcastPullResult`, autosync, drain y migración v2.
- `replace` → primero `archiveLocalNotesForOriginSwitch(label, origin, {stillValid})` en `main.ts`
  (abajo). Tras las esperas (ventanas, guardados pendientes: hasta ~3,5 s) y justo antes del archivo
  síncrono, `stillValid` re-comprueba que la elección sigue pendiente y es la misma (mismo
  `previous`/`next`, conectado, Cloud apagado); si no → `error: 'not-pending'` sin mover nada. Si el
  archivo falla →
  `{ok:false, error:'archive-failed', detail}` **sin pull** y la puerta sigue pendiente. Si va bien,
  `resolveOriginChoice('replace')` = lo mismo que `merge` **sin** `pushAllNotes`. `resolveOriginChoice`
  comprueba el estado **cacheado** (re-derivarlo tras archivar daría "sin notas" → `changed-empty`) y
  acepta también que la puerta ya se resolviera sola con el repo conectado adoptado.
- `cancel` → `disconnectGithubSync()` (lo mismo que `sync:disconnect`, incluido
  `cliConnect.cleanupAfterAppGithubDisconnect()`); notas y origen intactos.
- El IPC acepta un segundo argumento `backend?: 'github' | 'cloud'` (por defecto `'github'`; la guarda de
  reentrada es común): si ese backend no tiene elección pendiente → `not-pending` (también `cancel`). Y un
  tercero, `key`: la clave opaca de la elección que el usuario tiene en pantalla
  (`ActiveSyncStatus.originChoice.key`, `electron/originChoiceKey.ts` — GitHub: los dos repos y `stale`;
  Cloud: las dos cuentas, `stale` y `staleFrom`); si la elección pendiente ya no es esa (otra cuenta, el
  CLI cambió el repo…) → `not-pending` y no se aplica nada. Sin `key` (llamadas antiguas) no se comprueba.
  Con un registro `stale` del mismo repo, `resolveOriginChoice` no lo da por adoptado
  (`alreadyAdopted` exige `!stale` y que el registro sea de este dir): lo adopta con reset.

**Puerta de NoteFlow Cloud** (`refreshCloudOriginGate()` en `cloudSync.ts`, mismo modelo que GitHub;
tests e2e en `tests/electron/syncOriginCloud.test.ts` con un Cloud simulado de dos cuentas):
- **Estado derivado y cacheado** `'clear' | 'ask' | 'unreadable'` de (`cloudSync.enabled`,
  `account.getUserId()` de la app, `syncOrigin.cloud`, notas en disco, dir de notas). Cloud apagado, no
  configurado o sin sesión → `clear`. Se recalcula en `initCloudSync` (arranque),
  `bindCloudSyncToAccount` (cada cambio de cuenta), `enableCloudSync`/`disableCloudSync`, la resolución y
  al inicio de `pullNotes`/`retrySyncJournal`; las rutas calientes usan el cacheado
  (`cloudOriginBlocked()`, que lo re-deriva si se calculó para otra cuenta). Guarda de reentrada: el
  `statusListener` que emite una adopción no vuelve a derivarla.
- **Siembra** (instalaciones previas): sin `syncOrigin.cloud` pero con `settings.cloudSync.userId` (el
  dueño del journal/`pullSeq`), el origen guardado ES ese userId y se persiste (estricto) antes de decidir
  (`resolveStoredCloudOrigin`). `bindCloudSyncToAccount` siembra **antes** de que `resetCloudSyncState`
  sobrescriba `cloudSync.userId` (si no, quien cerró sesión con A antes de actualizar y entra con B
  adoptaría B sin preguntar). Si la siembra no se puede escribir, **no resetea**: el dueño sigue siendo A y
  todo queda bloqueado (`ownerMismatch()`: estado de otra cuenta = puerta cerrada; `enableCloudSync` no
  fija `userId` en ese caso) hasta que se pueda. Sin origen y sin `cloudSync.userId` → `no-origin`,
  adopta sin preguntar (= "Dueño desconocido"). Al evaluar la puerta solo se siembra en el dir por
  defecto; la siembra previa al reset de dueño graba siempre para el dir por defecto (ver "Un registro por
  dir de notas").
- **Bloqueada** (`ask`, `unreadable` o `ownerMismatch`): nada de Cloud se mueve. `pullNotes` devuelve un
  resultado vacío con `incomplete: true` (sin tocar `lastSync` ni poner `initialPullStatus = 'ok'`, así
  que tampoco hay catch-up); `retrySyncJournal` no drena; `schedulePush` (`onComplete('sync-gated:origin-choice')`),
  `schedulePushUnguarded`, `pushPathsNow`, los timers al dispararse, `scheduleDelete`/`scheduleDeleteDir`
  son no-op **sin journal** (la resolución resetea el journal); `flushPathForSnapshot` → `'gated'` (el
  snapshot del historial de versiones responde error, sin RPC); y, como defensa en profundidad,
  `uploadFileRow`/`removeRemoteByPathKeys` comprueban la puerta justo antes de enviar. Al pasar a bloqueada
  se cancelan los timers de push y `initialPullStatus` vuelve a `'pending'`. En `main.ts`:
  `runCloudSyncCycleOnce` re-deriva la puerta y sale pronto (emite estado, ni unlock ni pull ni drain), el
  tiempo real no arranca (`syncCloudRealtimeState`), "Mirror to GitHub" → `'origin-choice-pending'` y el
  pull manual (`cloud:pull`/`sync:pull-active`) → `error: 'origin-choice-pending'`.
  `CloudSyncStatus.originChoice` = `{previous:{userId,email?}, next:{userId,email?}, stale?, staleFrom?:
  {owner,repo}, githubConnected?}` solo en `ask` (`githubConnected` se calcula al leer, no se cachea).
- **Adopción estricta** (`adoptCloudOrigin`), mismo orden que GitHub: (1) settings legible; (2) con reset:
  `cloud-sync-state.json` reescrito vacío con escritura que propaga errores (journal + copia de las
  bases), el almacén de bases compartido de esa cuenta y este dir vaciado y los de otras cuentas del dir
  olvidados (`resetBases` → `reset()` + `forgetAppStores`), caché de claves de nota, timers, avisos de
  conflicto, `stateGeneration++`
  (lo que estuviera en vuelo no persiste nada); (3) **una** read-modify-write de `settings.json` que quita
  `pullSeq/pullCursor/lastSync/pullRetry/basesBootstrapped/basesBootstrapPending` del `cloudSync` leído
  del fichero, fija `cloudSync.userId` y escribe `syncOrigin.cloud = {userId, email, notesDir}` sin
  `stale` — en un `replace`, marcando además `syncOrigin.github` `stale` en esa misma escritura —;
  (4) memoria e `initialPullStatus = 'pending'`. Fallo → `false` → `unreadable`. Reset siempre, salvo
  `same` no-stale y `no-origin` (que tampoco tocan `cloudSync.userId`: eso es de `bindStateOwner`).
  Encaja con el reset por cambio de cuenta de `bindCloudSyncToAccount` (ver `monetization.md` "Dueño de la
  cuenta"): la adopción es idempotente con él.
- **Resolución** (`sync:resolve-origin(choice, 'cloud')` → `resolveCloudOrigin` en `main.ts`):
  `merge` → `resolveCloudOriginChoice('merge')` (adopta con reset) + ciclo manual: unlock → pull (primer
  sync de la cuenta) → el catch-up sube todo lo local → drain. `replace` →
  `archiveLocalNotesForOriginSwitch` con etiqueta `identityArchiveLabel` de donde venían las notas (la
  cuenta anterior; con `stale`, el repo `staleFrom`) y `stillValid` = Cloud encendido, misma sesión y
  misma elección pendiente; error → `archive-failed`, nada adoptado ni bajado; OK → adopta (marca GitHub
  `stale`), `disconnectGithubSync()` si GitHub estaba conectado (su repo tiene las notas apartadas; incluye
  la limpieza del CLI) y ciclo (solo baja: no queda nada sincronizable que subir). `cancel` →
  `disableCloudSync()` + `stopCloudAutoSync()` + `dropRestoreSurface('cloud')`: sesión, notas y origen
  intactos; no vuelve a preguntar hasta que el usuario encienda Cloud a mano (o un login nuevo reactive lo
  pagado, ver `monetization.md`).
- **"Connect the CLI too"** (`cli-connect:*`) se rechaza con `originChoicePending` mientras la elección del
  backend correspondiente está pendiente (GitHub: también con su puerta cerrada); la UI deshabilita el botón
  con la explicación.

**Cruce entre backends (`stale`).** El "usar solo las notas de…" de un backend sustituye las notas en
disco, así que el origen del **otro** deja de ser verdad: `replace` de GitHub marca `syncOrigin.cloud`
`stale` y `replace` de Cloud marca `syncOrigin.github` `stale`, siempre en la misma escritura que la
adopción (sembrando antes el registro implícito de una instalación previa — `withSeededOrigin` —, y solo
si es del mismo dir). `merge` no marca nada. Después, ese backend pregunta con notas en disco **aunque
la identidad sea la misma** (encender Cloud con la cuenta de siempre, reconectar el mismo repo), y sin
notas se re-adopta con reset (`stale-empty`: sin él, el `pullSeq` de la cuenta saltaría sus notas, que ya
no están en disco). Las etiquetas del diálogo nombran de dónde vienen las notas: GitHub `stale` →
`staleFrom.email` (la cuenta de Cloud); Cloud `stale` → `staleFrom` = `owner/repo` del `syncOrigin.github`
vigente. Desconocido → `''` y el renderer pone un texto genérico ("another sync" / "another NoteFlow
account").

**Archivo local** (`electron/notesArchive.ts`, sin Electron, root inyectado — `main.ts` usa
`userData/notes-archive`; tests en `tests/electron/notesArchive.test.ts`):
`archiveSyncedNotes({ notesDir, archiveRoot, label, origin?, keep?, now? })` →
`{ archiveDir, movedDirs, movedNoteIds, movedFiles, filteredFiles, copiedFiles }` (lanza
`NotesArchiveError` con `rolledBack`/`stranded`/`archiveDir`), `listArchives(root)` (más reciente
primero), `hasArchives(root)`. Mueve a `<root>/<label>-<ISO ':'→'-'>/notes/` las carpetas de
`listSyncedNoteDirs` y los json `groups`, `folders`, `section-colors`, `note-order`, `templates`,
`snippets` (`ARCHIVED_METADATA_FILES`), y escribe `manifest.json` (versión, fecha, etiqueta, origen, dir
de notas, qué se movió/filtró/copió — para un futuro "restaurar"). **`ui-settings.json` se copia y se
queda** (apariencia del dispositivo). Las `localOnly` y las vinculadas no se tocan.
- **Metadatos que también describen notas que se quedan:** los grupos/carpetas de una nota `localOnly`
  o de una **vinculada** (su `group`/`folder` va en `linked-notes.json` pero el id apunta a
  `groups.json`/`folders.json`), su sitio en `note-order.json` o los colores de sus secciones (en una
  vinculada, su única sección = nombre del fichero, `sectionName`). Mover el
  fichero entero los dejaría colgando, así que se **archiva el original completo** y se deja en su sitio
  una **versión filtrada** con solo las entradas que usan las notas que se quedan (una carpeta conservada
  arrastra su grupo; `filterMetadataForKept`/`collectKeptRefs`, puros). Nada usado → no queda fichero.
  Efecto aceptado: en el primer pull del repo nuevo (sin base) esas entradas se **unen** con las del repo
  y se suben (son solo nombres/colores de grupo — el mismo tipo de referencia inofensiva que ya se
  documenta para la nota de bienvenida en "Notas solo-locales").
- **Antipérdida:** síncrono (nada más del proceso main escribe el dir mientras corre). Por elemento,
  `rename`; si `EXDEV` (otro volumen) → copia recursiva + verificación byte a byte + borrar el origen (si
  ese borrado falla a medias, restaura el origen desde la copia verificada). Cualquier fallo (EBUSY/EPERM
  de Windows…) **deshace todo** en orden inverso (un fichero filtrado se sustituye al devolver el original:
  `rename` de fichero reemplaza) y lanza; con el rollback completo se retiran las carpetas vacías del
  archivo. Si el propio rollback falla, no se borra nada más: el error lista "original → copia en el
  archivo" y lo movido queda en el archivo.
- **Orquestación en `main.ts`** (`archiveLocalNotesForOriginSwitch(label, origin)`, reutilizable por
  backend): cierra las stickies y ventanas de sección de esas notas (con `close()`, su `beforeunload`
  vuelca lo pendiente) y espera, vuelca los guardados pendientes de la ventana principal
  (`flushMainWindowEdits`; el renderer además hace `settleNoteWrites()` antes de invocar), marca los
  movimientos como escrituras internas para el watcher, pasa los `group`/`folder`/`sectionName` de las vinculadas
  como `keep` (`KeepRefs.groupIds/folderIds/sectionNames`), archiva, quita cada carpeta del índice semántico (`aiIndex.removeFromIndex`; metadatos →
  `markStaleUnknown`), emite **`notes-archived`** (abajo) y después `notes-updated` sin ruta (recarga
  notas, grupos, alarmas). **Un guardado
  tardío no recrea una nota archivada:** `applyNoteWrite` rechaza escribir en una carpeta archivada en
  esta sesión mientras no exista (si un pull la trae de vuelta, se escribe normal). Notas temporales:
  `checkExpiredNotes` solo recorre el dir; las archivadas ya no están. Journal/timers/caché de shas: los
  resetea la resolución.
- **Las notas archivadas salen de la memoria de cada ventana (`notes-archived`).** La recarga sin ruta
  no basta: `loadNotes` ignora a propósito un resultado **vacío** mientras el store tiene notas (un
  `readdir` vacío transitorio en Windows; además `fs:read-all-notes` reintenta 6×800 ms antes de dar
  vacío), y un dir vacío es justo lo que deja el archivo cuando el remoto nuevo no trae nada (repo o
  cuenta nuevos) o el pull falla — la barra lateral seguía mostrando las notas archivadas y el editor
  la que estaba abierta. Por eso `forgetArchivedNoteDirs` (`main.ts`) emite a **todas** las ventanas
  `notes-archived` `{noteIds, dirs}` (ids de `ArchiveResult.movedNoteIds` + los leídos antes de archivar;
  `dirs` = nombres de carpeta, por si un id no se pudo leer) **antes** del `notes-updated`, y cada ventana
  que carga notas (`bindArchivedNotes()` de `notesStore`, enlazado en `MainApp` — principal y sticky —,
  `SectionWindowApp` y `AiChatWindowApp`) llama a
  `removeArchivedNotes`: lógica pura en `src/lib/archivedNotes.ts` (`withoutArchivedNotes`, tests en
  `tests/lib/archivedNotes.test.ts` y `tests/stores/notesStoreArchived.test.ts`) — quita las notas por
  id o por nombre de carpeta (nunca una vinculada; las `localOnly` no vienen en el evento), cierra sus
  paneles (los demás se quedan; sin ninguno, depende del rol de la ventana — `fallbackToAnotherNote:
  windowRole !== 'section'` en `removeArchivedNotes` —: la principal abre la primera nota que queda, no
  archivada si la hay, y una sticky también, si su cierre previo — `closeWindowsShowingNotes` — no llegó
  a tiempo; solo las de rol `section`, la ventana de sección y la del chat, se quedan vacías), suelta
  sus desbloqueos de sesión, **descarta** sus guardados con debounce
  (`discardPendingEdits`: no se intenta escribir, así que no hay error) y reprograma las alarmas. Es
  **solo memoria**: no pasa por `deleteNote` ni toca disco o remoto; cualquier escritura posterior de
  esas notas es un no-op porque todos los caminos de escritura buscan antes la nota en el store. No
  queda ninguna lista de ids vetados: si el pull trae una nota con el mismo id, la recarga normal la
  vuelve a añadir. También se emite si el archivo falla **sin** poder deshacerse del todo (las carpetas
  que quedaron en el archivo ya no están en el dir). Y si el archivo dejó el dir **sin ninguna nota**,
  `fs:read-all-notes` no reintenta (`notesDirEmptiedByArchive`: vacío es la respuesta real) — sin eso,
  con el store ya vacío, la ventana mostraría "Loading notes…" ~4 s. El flag se limpia en cuanto el dir
  vuelve a tener notas, por cualquiera de tres caminos: un guardado (`applyNoteWrite`), un pull de
  cualquiera de los dos backends que escriba alguna carpeta de nota (`broadcastPulledNotes`, si
  `updatedFiles` no viene vacío — por ahí pasan los pulls de GitHub, también el manual, y los de Cloud;
  el primer pull del Device Flow no, pero emite una recarga completa) o un `fs:read-all-notes` que
  encuentre notas. El del pull hace falta porque, cuando no hay
  borrados ni cambios de metadatos, las notas bajadas se recargan una a una (`notes-updated` con ruta →
  `syncNote`, que no pasa por `fs:read-all-notes`): sin él el flag seguiría puesto y un `readdir` vacío
  transitorio posterior (vuelta de suspensión) ya no se reintentaría.
- **UI de las copias:** Ajustes → Sync muestra "Open local copies" cuando `sync:archives-status` dice que
  hay alguna (`sync:open-archives` → `shell.openPath`; `SyncOriginNotices.tsx`): con un backend activo es
  la fila **"Local copies"** de la lista de datos de la vista general (`LocalCopiesRow`, antes de la fila
  del CLI); sin vista general (selector inicial, detalle de Cloud o de GitHub) es una línea al pie
  (`LocalCopies`) — las copias sobreviven a la conexión que las creó. Se relee con cada
  `sync:status-changed` / `cloud:status-changed`. Restaurar desde la app **no existe** todavía (el
  manifest lo permitirá).

**Renderer:** `OriginChoiceDialog.tsx` (genérico: `{ backend: 'github'|'cloud', previousLabel,
nextLabel, stale?, disconnectsGithub?, onResolve(choice) → Promise<{ok, error?}>, onClose, busy? }`),
montado por `TitleBar.tsx`, que resuelve con `resolveGithubOrigin` o `resolveCloudOrigin` según
`syncStatus.backend`: se abre solo cuando aparece una elección nueva en `ActiveSyncStatus.originChoice`
(`{previous, next, key, stale?, disconnectsGithub?}` — `key` vuelve con la respuesta —, etiquetas — GitHub `owner/repo`, Cloud el email; `''` =
desconocida → texto genérico de `src/lib/originChoiceLabels.ts`; la clave de "Decide later" incluye
backend, `stale` y etiquetas), se reabre desde el botón de sync (estado `choice` de
`src/lib/syncStatus.ts`, prioridad justo tras `syncing` y antes de "locked": icono de aviso ámbar, píldora
"Action needed", nunca "Synced"; el clic abre el diálogo; vale para los dos backends) o desde Ajustes
(evento `noteflow:open-origin-choice`). **En Ajustes → Sync** la elección pendiente es siempre la del
backend activo, así que vive en la vista general (`SyncOverview.tsx`, que lee el mismo
`ActiveSyncStatus` que la titlebar): la insignia de la tarjeta de estado dice "Action needed" (`choice`
pasa tal cual por `overviewBadge`; tono `warn`; `isLinkActive` = false → el mapa pinta todos los enlaces
discontinuos — `src/lib/syncOverview.ts`, testeado), **"Sync now" queda deshabilitado** y justo debajo de
la tarjeta sale el aviso ámbar con el botón "Choose…" (`OriginPendingNotice` en `SyncOriginNotices.tsx`,
texto `settings.sync.originPending` para los dos backends). Con la elección de **Cloud** pendiente, el
"Mirror to GitHub" de la fila de GitHub en pausa (`GitHubPausedRow`, que lee el mismo
`ActiveSyncStatus.originChoice`) también queda deshabilitado, con ese texto como tooltip — antes abría
la confirmación y main lo rechazaba. Un pull o un espejo que se cuelen igualmente
responden `origin-choice-pending` y se muestran como error (`pullOriginPending` / `mirrorOriginPending`).
La fila "noteflow CLI" deshabilita "Connect the CLI too" (`useCliConnect.originPending`, leído de
`getCloudStatus()` / `getSyncStatus()` y sus eventos) con `settings.sync.cli.originPending` como tooltip
y como línea bajo la fila. `useGitHubSync` escucha `sync:status-changed` y avisa a `SyncPanel` si GitHub
quedó desconectado desde fuera (el "Cancel" del diálogo, o el `replace` de Cloud).
Tres opciones sin preselección ni foco en ninguna (el foco va al propio diálogo) +
"Continue"; Escape / "Decide later" solo cierran (la elección sigue pendiente). Con `archive-failed` muestra
el error y no se cierra. Con Cloud: "Cancel" explica que apaga NoteFlow Cloud en este dispositivo (la
sesión sigue), "Use only the notes from …" avisa si desconectará GitHub Sync, y con `stale` la intro dice
que las notas vienen ahora de otra sincronización.

**Estado y fuera de alcance.** Cubiertos: GitHub Sync y NoteFlow Cloud en la app (las dos puertas de
arriba) y el CLI (2.14.0, GitHub y Cloud, con su propio espejo de la decisión y la misma forma de
`syncOrigin`: ver "El CLI con GitHub" arriba y `monetization.md` § "Cliente CLI (headless)"). En el CLI
**no existe** "usar solo lo remoto" (ni archivo local): solo `noteflow origin merge` / `--merge`, o
cancelar con `logout` / `cloud logout`; esa opción es de la app. **Fuera de v1 (pendiente):** restaurar una
copia desde la app y preguntar al desconectar.

### GitHub Sync (`electron/githubSync.ts`)
- **Auth:** Device Flow OAuth — sin client secret; el usuario autoriza en
  `github.com/login/device`. Client ID `Ov23liut9QOJ2pJFF0KR` (público por diseño).
- **Token:** `safeStorage.encryptString()` (cifrado a nivel OS) con fallback a base64, en
  `settings.json`.
- **Modelo de rutas:** el remoto espeja el local — `<dir>/note.md`, `<dir>/<secId>.md`; los json
  de metadatos y README en la raíz. Las rutas relativas se codifican **por segmento**
  (`encodeRemotePath`). Push/delete por archivo siguen usando la **Contents API** (acepta rutas
  con `/`); el **listado** usa la **Git Trees API** (`GET /git/trees/{branch}?recursive=1`,
  `default_branch` cacheado **por repo** junto con el `id` numérico — `getRepoInfo`; antes era un
  valor global que sobrevivía a un cambio de repo hecho por el CLI).
- **Push:** `schedulePush(relPath, content, onStart?, onEnd?)` — debounce 5s **keyed por ruta
  relativa** (dos archivos de la misma nota debouncen independientes); llamado desde
  `fs:write-note` (por cada archivo escrito), `groups:set`, `folders:set`, `section-colors:set`,
  `note-order:set`. Los callbacks alimentan `pendingPushFiles` → evento `sync:push-state`.
  Cada push se apunta en el **journal** (abajo) al armar el timer y se da de baja al completar;
  un push fallido setea `syncError` y queda journaled para que `retrySyncJournal` lo reintente
  (antes se perdía hasta que el usuario reeditara). Con GitHub como backend activo cada subida de un
  fichero de nota **o de un JSON de raíz** es **condicionada** (tres vías contra su base, ver "Subida
  condicionada"): si el fichero cambió en GitHub desde la versión de la que desciende el disco, **no** se
  sube — no es un error (sin `syncError`, sin bump de `lastSync`): el op queda `stale` y se pide un pull.
  **Push durable por lotes:** `pushPathsNow(notesDir, relPaths)` sube un set de archivos **ya**
  (awaited, sin debounce, leyendo de disco) y **NO bumpea `lastSync`**. Lo usan `notes:write-imported` y
  las tools del chat: lo importado llega a GitHub cuanto antes (la regla de borrado del pull ya no puede
  borrar una carpeta sin base, pero hasta la etapa 1 la de `updated <= lastSync` sí podía, y por eso nació
  esto). No-op si el gate de push está cerrado (`initialPullStatus!=='ok'`) — ahí
  `flushPendingLocalChanges` las sube tras el primer pull.
- **⚠️ INVARIANTE — un PUT solo ocurre si el contenido DIFIERE del remoto.** La Contents API
  **commitea un PUT idéntico igualmente** (un commit cuyo tree es el del padre), así que reenviar un
  fichero sin cambios ensucia el historial sin cambiar nada: el repo del usuario llegó a tener un
  **23,8 % de commits vacíos** (ráfagas de 170+ sobre 309 ficheros). Dos guardas, ninguna con
  requests extra:
  1. **`upsertRemoteFileNow`:** el GET que ya hace para obtener el `sha` (token de concurrencia que
     la Contents API exige) devuelve **el git blob sha** del fichero → si coincide con
     `gitBlobSha(content)` **no hay PUT** y la función retorna OK. Los llamantes que cuentan
     `pushed++` y limpian el journal **siguen siendo correctos**: el remoto ya tiene exactamente ese
     contenido, la intención está satisfecha. Defensivo: si la respuesta no trae un `sha` string (un
     directorio responde con un array) no se salta nada. El reintento por conflicto (`_retrying`)
     reentra por la misma función y hereda la guarda.
  2. **Catch-up del pull** (`flushPendingLocalChanges`): ver abajo.
- **Pull:** `pullNotes(notesDir)` — agrupa los blobs del árbol por carpeta de nota y decide por fichero
  contra las bases del almacén compartido (`SyncState.shas` es la vista de la app de ese almacén). Un solo
  pull a la vez; cada 25 carpetas cede el turno. Por carpeta: (1) **camino de conflicto** (solo con GitHub
  como backend activo, `conflictsAllowed`) cuando algún blob listado no es su base (o una base desapareció
  del tree) o hay un op `stale` bajo la carpeta: `planGithubDirConflict` → **fast-forward** (solo cambió
  GitHub: la carpeta remota se aplica, diga lo que diga `updated:`; salvo que deje de listar una sección
  viva con prueba de edición, `dropsLiveSection`, que la manda a la fusión) o **fusión**
  (`resolveRemoteDirConflict` → `mergeGithubConflictDir`, ver "Subida condicionada" abajo); (2) **caché**:
  ancla y secciones iguales a su base → se salta sin ninguna petición; (3) sin base del ancla, la regla
  histórica: el `updated:` de `note.md` decide la carpeta entera (remoto más nuevo → se escribe entera y
  se borran las secciones locales que GitHub no tiene; misma versión → solo las secciones cambiadas que
  el ancla local lista y siguen en su base). Todo lo que escribe va bajo el lock de la nota y con las bases
  releídas (I3/I4): si la carpeta cambió aquí durante las descargas, otro proceso movió una base desde el
  listado o el almacén no se pudo leer (`basesFresh`), no escribe nada y queda para el siguiente pull
  (`incomplete`). Una versión del listado que es la que acaba de reemplazar un PUT propio (`replacedShas`,
  60 s: las lecturas de GitHub pueden ir unos segundos por detrás) también se aplaza, y una versión que este
  disco envió sin ver la respuesta se adopta (`sent`). `updatedFiles` lleva paths de DIRECTORIOS. **No hay
  cursor:** cada pull lista el árbol completo (`git/trees?recursive=1`). Si un GET falla (`getRemoteFile`
  se traga el error y devuelve `null`; también si no logra los bytes de un fichero de más de 1 MB, ver
  "Ficheros de más de 1 MB") o el tree viene truncado, el pull no añade nada a `errors` pero devuelve
  `incomplete: true` (no se muestra; solo frena la caducidad de notas temporales, ver `patterns.md`).
  **Borrado local de una nota ausente de GitHub:** solo con `shouldRunDeletionRule` (abajo) y solo si
  **todos** los ficheros de la carpeta siguen exactamente en su base (`localDirIsAtBase`: GitHub los conocía
  y se borraron allí), con las bases frescas, GitHub confirmando por la Contents API que el `note.md` no está
  (un listado puede ir por detrás) y bajo el lock de la nota. Si algo de la carpeta es solo de aquí (sin base
  o distinto de ella), o las bases vienen del `.bak` (`restored`), la carpeta **vuelve a subir entera**
  (`restoreRemoteDir`: una edición gana al borrado). Una carpeta de la que GitHub aún tiene algún fichero
  sin su `note.md` (un borrado a medias de otro dispositivo, o lo que quedó de uno que cruzó una edición)
  no se toca hasta que lo que queda lleva 60 s igual; entonces se suben los ficheros que GitHub no tiene.
  Una carpeta que `noteflow delete` de este equipo está borrando (`cliPendingDirDeletes`) no se vuelve a
  bajar mientras GitHub siga en esas versiones.
  **Repo existente VACÍO (sin commits):** la Git Trees API responde **409 "Git Repository is
  empty."**; `fetchRemoteTree` (único listado: pull, espejo, `deleteRemoteDirNow`, migración v2) lo
  trata como listado **vacío y completo** — `isGitHubEmptyRepoError(status, message)` en
  `syncState.ts` (puro y testeado; exige status 409/404 **y** el mensaje de repo vacío, cualquier otro
  error sigue propagándose). El pull inicial termina OK (`initialPullStatus: 'ok'`, sin `syncError`) y
  el catch-up sube las notas locales; antes quedaba `failed` con el error visible hasta un "Sync now"
  manual. Sin riesgo para la regla de borrado: sin marcador v2 el remoto no es v2. `githubRequest`
  rechaza con `GitHubApiError` (mensaje de GitHub + `status` HTTP) para poder distinguirlo.
  **Secciones que llegan después de su ancla (arreglado):** el push sube `note.md` y las secciones
  en commits **separados** (cola serializada, debounce por fichero). Un pull entre medias aplicaba el
  ancla nueva con las secciones viejas y cacheaba el sha del ancla; como la caché solo miraba el ancla
  (y, sin caché, `remoto <= local` también salta), la carpeta se saltaba para siempre y las secciones
  nuevas no se bajaban nunca (reproducido con un GitHub simulado). Ahora la caché guarda también el
  sha de cada **sección** y `planSectionRefresh` (`syncState.ts`, puro y testeado) separa las
  secciones del tree no reconciliadas: si el fichero local ya es ese blob (`gitBlobSha`) se cachea
  sin request (cubre los pushes propios y las cachés de builds anteriores — la primera pasada tras
  actualizar solo lee disco); las demás pasan a "cambiadas". Con secciones cambiadas se hace el GET
  del ancla: **misma versión** (`updated` igual) → se bajan solo esas secciones (regla de secciones
  sueltas de Cloud); **local estrictamente más nuevo** → se respeta y **no** se cachea (cuando aterrice
  el push propio vuelven a ser la misma versión y se bajan las secciones que este dispositivo no
  tocó); timestamps ilegibles → salto histórico, cacheado. Se ignoran las secciones con `upsert` o
  `delete` pendiente en el journal, y las que el **ancla local no lista** (`listAnchorSectionFiles`
  de `cloudSyncLogic.ts`: p. ej. dos dispositivos que migraron la misma nota v1→v2 tienen el mismo
  `updated` pero ids de sección aleatorios distintos — se bajarían como huérfanas).
  ⚠️ **Nunca con GitHub como espejo obsoleto:** con **Cloud habilitado** (leído fail-closed con
  `isCloudSyncEnabledFailClosed()`, como la regla de borrado) o con **`needsFullReconcile`**
  pendiente, no hay refresco de secciones (ni GET del ancla por ellas, ni se cachean las
  "cambiadas"; solo se adoptan las idénticas) — `shouldRefreshSections`, puro en `syncState.ts`. En
  ese estado el repo puede tener "ancla t2 + sección X vieja" mientras Cloud ya trajo X' con el mismo
  t2 (el catch-up subió el ancla pero no la sección); refrescar escribiría X encima de X' y el
  catch-up, que compara con el tree ya leído, descartaría la subida de X': X' perdida. Se decide
  antes del bucle y se re-comprueba justo antes de escribir. Una carpeta con ancla cacheada que ya **no existe en local** se
  sigue saltando (nunca se resucita desde aquí). En el estado estable no hay GETs nuevos.
  ⚠️ Caso límite no cubierto: si el ancla nueva lista una sección que aún no está en el tree, el
  pull intermedio no la crea (sí llega luego por lo anterior); si en ese hueco el usuario edita la
  nota, el editor puede recrearla vacía y subirla (Cloud lo evita bajando las secciones listadas).
  El **journal** (abajo) además guarda al pull de los agujeros de datos: se salta dirs remotos con `deleteDir` pendiente y ficheros con `delete` pendiente (no resucitar borrados que
  aún no aterrizaron), y la regla de borrado local se salta cualquier dir con `upsert` pendiente
  (su push no aterrizó; borrarlo sería pérdida de datos — el upsert se apunta al **armar** el timer,
  así que también cubre la ventana de debounce de 5 s).
- **⚠️ Con Cloud habilitado, GitHub NO borra nada en local (espejo de solo-escritura).** La regla de
  borrado del pull asume que `lastSync` significa "el remoto conocía TODO lo que había en disco en
  ese instante", y esa premisa se rompe en cuanto GitHub queda **pausado por NoteFlow Cloud**: no
  recibe pushes y su `lastSync` deja de describir lo que el repo contiene, así que las notas que
  llegan por Cloud están ausentes del repo **y** con `updated <= lastSync` → la regla las borraba
  (bug de pérdida de datos real: un usuario perdió 42 notas al pulsar Sincronizar en Settings → Sync
  → GitHub). La decisión vive en `shouldRunDeletionRule(lastSyncTime, needsFullReconcile,
  cloudEnabled, remoteIsV2, treeTruncated)` (`syncState.ts`, puro y testeado): solo se borra con
  `lastSync` válido (no nulo ni NaN), remoto v2, **Cloud deshabilitado**, sin reconcile pendiente y
  con el **listado del tree completo** — si GitHub lo trunca (`truncated: true`, repos enormes), una
  carpeta ausente del listado puede seguir existiendo en remoto, así que ese pull no borra nada en
  local (además marca el resultado `incomplete`, ver arriba). `pullNotes` lee
  `cloudEnabled` de `settings.json` **plano y fail-closed** (`isCloudSyncEnabledFailClosed()`: si el
  fichero no se puede leer o parsear responde "Cloud activo" ⇒ no borrar; solo la ausencia de sección
  `cloudSync` — el usuario solo-GitHub — responde false), y lo más tarde posible dentro del pull.
  No usa `readSettings()` porque ese degrada cualquier fallo a `{}` = fail-**open** en un guard
  antipérdida. Importar `cloudSync.ts` sería un ciclo: ahora es él quien importa `githubSync.ts`.
- **`needsFullReconcile` (flag one-shot en `settings.githubSync`, ausente = false):** gobierna el
  **catch-up completo de subida**. Lo pone `markNeedsFullReconcile()` (setter en `githubSync.ts`:
  escribe la variable en memoria **y** `settings.json` a la vez, porque cada push hace
  `settings.githubSync = syncSettings` y machacaría un write externo; no-op sin repo conectado), y lo
  llaman **`enableCloudSync()` Y `disableCloudSync()`** — marcar también a la **salida** es lo que
  protege a) a los usuarios que ya tenían Cloud activo de builds anteriores (nunca recibieron el flag
  al entrar y no hay backfill en el arranque) y b) a las notas que Cloud trajo de otro dispositivo con
  un `updated` viejo, que el flush normal nunca sube. Cerrar sesión (y el apagado por suscripción
  caducada) pasa por `disableCloudSync()`, así que también marca. El **primer pull que termine OK** lo consume y corre `flushPendingLocalChanges`
  con `previousLastSync = undefined`, que re-encola todas las carpetas de nota **cuyo `updated` sea
  parseable** (las que no lo sea se saltan, igual que en el flush normal) — y dentro de cada una,
  solo los ficheros que **difieran** del remoto (filtro por blob sha, abajo: es justo el caso que
  producía las ráfagas de 170+ commits vacíos). Solo se limpia en el camino
  de éxito, nunca en el `catch`. Mientras Cloud siga habilitado, los pulls posteriores corren el flush
  **normal** (desde `previousLastSync`): mantiene el repo razonablemente fresco sin re-subir el corpus
  entero, pero ⚠️ **filtra por el `updated` del `note.md`, no por el momento de llegada**, así que una
  nota que Cloud traiga con `updated` anterior a `previousLastSync` NO se sube — de ahí que el flag se
  vuelva a poner al apagar Cloud, que es cuando el borrado se rehabilita.
  ⚠️ Al tocar cualquier `syncSettings = { ...s, … }` usar como base `syncSettings ?? s` (patrón de
  `persistMigratedAt`): las closures del push debounced viven minutos (debounce + cola de mutaciones
  serializada) y escribir sobre el snapshot viejo borraría un `needsFullReconcile` puesto entretanto,
  re-armando la regla de borrado.
- **Espejo local → repo (`mirrorToGitHub(notesDir)`), acción manual solo-Cloud:** deja el repo como
  **copia exacta** del dir de notas — sube lo que falte o difiera, **borra del remoto** lo que ya no
  exista en local y reafirma el marcador v2. Botón "Mirror to GitHub"/"Espejar en GitHub" en
  Settings → Sync → GitHub, **junto a "Desconectar" y solo si Cloud está
  habilitado** (con diálogo de confirmación: el repo se sobrescribe y se borran ficheros de él).
  Existe porque con Cloud activo GitHub es un espejo de **solo escritura**: no recibe borrados y el
  flush del pull filtra por el `updated` del `note.md`, así que una nota que Cloud trajo de otro
  dispositivo con `updated` viejo nunca sube. "Sincronizar ahora" (`sync:pull`) queda oculto y rechazado con Cloud activo.
  - **Gate de Cloud en `main.ts`** (`sync:mirror-to-github` → `{ok:false, error:'cloud-required'}`
    si Cloud está apagado, y `{ok:false, error:'cloud-initial-pull-pending'}` si el pull inicial de
    Cloud de este dispositivo aún no está en `'ok'` **o** quedan filas en el set de reintento del
    pull (`hasPendingPullRetries()`): en un dispositivo recién activado, o con carpetas que no se
    pudieron aplicar, el disco todavía no es el estado de la cuenta y el espejo borraría del repo
    todo lo no descargado): `githubSync.ts` no puede importar `cloudSync.ts` (ciclo). El handler no
    emite `notes-updated` (el disco no cambia), solo `sync:status-changed`.
  - **Decisión pura y testeada en `electron/mirrorPlan.ts`** (sin imports de Electron, patrón
    `syncState.ts`): `planMirror(localFiles, remoteBlobs, metadataFilenames)` → `{toUpload, toDelete,
    unchanged}`. Los idénticos se saltan **sin ninguna request** comparando el **git blob sha
    calculado en local** (`gitBlobSha` = `sha1("blob <bytes>\0<content>")`) con el sha del tree.
  - ⚠️ **Dos condiciones más para borrar, ambas antipérdida:**
    1. **Solo se toca lo que hay dentro de una carpeta de nota REAL del remoto**, es decir anclada
       por `<dir>/note.md` (misma regla que `groupRemoteNoteDirs`). Una carpeta remota **sin ancla**
       se deja **intacta por completo** (ni `deleteDir` ni `delete` por fichero): no es una nota para
       ninguna parte de la app y el pull ni la mira, así que dejarla no resucita nada, mientras que
       journalar un `deleteDir` sobre ella sería peligroso — si luego se apaga Cloud,
       `retrySyncJournal` la drena con `deleteRemoteDirNow`, que barre **todo** lo que cuelgue de
       `<dir>/` sin allowlist (un `docs/` del usuario perdería `<dir>/docs/logo.png` y sus subcarpetas).
       *Efecto colateral aceptado:* secciones huérfanas de una carpeta cuyo `note.md` nunca se subió
       no se limpian; el pull las ignora igual.
    2. **Si falló la lectura de CUALQUIER fichero local, la fase de borrado se salta entera.** Con
       la foto local incompleta, "no existe en local" no significa nada: un `note.md` ilegible
       (EACCES, lock de antivirus) parecería una nota borrada y se llevaría su carpeta del repo. El
       resultado lo comunica con un **código** en `warnings` (`'deletions-skipped-unreadable'`) que
       el renderer traduce, separado de `errors` — ahí van los mensajes crudos de la API de GitHub,
       que no son copy nuestro.
       En la misma línea, el espejo empieza con un `readdirSync(notesDir)` explícito: `listNoteDirs`
       traga el fallo y devuelve `[]` (tolerancia intencionada que usan otros sitios), lo que aquí
       sería indistinguible de "el usuario borró todas las notas" — vaciaría el repo **y** el run
       parecería limpio. Un dir **vacío pero legible** sí espeja (vaciar el repo es justo lo que se
       pide, y el diálogo lo avisa).
  - ⚠️ **`toDelete` viene AGRUPADO en entradas de journal (`MirrorDeletion`)**, no como lista plana:
    una carpeta de nota que ya no existe en local se borra como **un solo `deleteDir` con clave
    `<dir>`** (como `scheduleDeleteDir`), y el `delete` por fichero queda solo para secciones sueltas
    de una nota que SÍ sigue en local y para ficheros de raíz. Es una **cuestión de pérdida de
    datos**, no de estética: si el DELETE de `<dir>/note.md` falla y estaba journalado como `delete`
    de fichero, el pull **no lo respeta** — `shouldPullSkipDir` solo mira `deleteDir`, y el ancla se
    reescribe sin pasar por `shouldPullSkipFile` (esa guarda solo cubre las secciones) → la nota
    borrada resucita en disco y Cloud la propaga a todos los dispositivos.
  - ⚠️ **Allowlist de borrado (`isMirrorDeletable`) — lo crítico:** solo se borra (a) `<dir>/*.md`
    dentro de una carpeta de nota, (b) un `METADATA_FILENAMES` de raíz, (c) un `.md` plano de raíz
    (restos de v1). **Nunca** `README.md` (lo escribe NoteFlow y no existe en local), nunca nada con
    un segmento que empiece por `.` (marcador `.noteflow-format`, `.github/`, `.gitignore`), nunca
    otras extensiones de raíz (LICENSE…) ni anidamiento más profundo. La lista de metadatos se
    **pasa como parámetro** para no crear un 5º espejo de `METADATA_FILENAMES`.
  - **Durabilidad:** toda subida/borrado pasa por `upsertRemoteFile`/`removeRemoteFile` (la cola
    serializada) y se journala con las mismas claves que el push/delete normales, **persistiendo
    `sync-state.json` en el acto** al journalar cada borrado (como `scheduleDelete`/
    `scheduleDeleteDir`): si se persistiera solo al final, cerrar la app a media pasada dejaría la
    carpeta a medio borrar en el repo y **sin** entrada en el journal → el siguiente pull manual
    resucitaría la nota desde el `note.md` que quedó. ⚠️ **Pero aquí el
    journal NO significa reintento automático:** el espejo solo corre con Cloud activo, y en ese
    estado **nada drena el journal de GitHub** (el tick del autosync sale antes — `main.ts` — y
    `retrySyncJournal` está gateado por `initialPullStatus === 'ok'`). El journal sirve de red ante
    crash y de **guarda del pull manual** (un `deleteDir` pendiente impide que "Sincronizar ahora"
    resucite la nota); la recuperación real de un fallo es **volver a lanzar el espejo**, y la única
    señal son `syncError` y los `errors` que devuelve la acción. Si más tarde se apaga Cloud, un
    `deleteDir` journalado sí se reintenta vía `deleteRemoteDirNow`, que barre **todos** los blobs
    bajo la carpeta (igual que borrar una nota normalmente).
    Tras cada subida/skip se cachea el sha de los anclas `<dir>/note.md` y de los metadatos, y se
    poda con `pruneShas` a lo que queda en el remoto. Los ficheros que resultan **idénticos** también
    dan de baja su `upsert` journalado (un timer de push cancelado al empezar): dejarlo colgado
    desarmaría para siempre la regla de borrado local de ese dir (`shouldDeletionRuleSkipDir`).
  - **Al terminar SIN errores** bumpea `lastSync` (al instante **previo** a leer el disco, para no
    exponer a la regla de borrado una nota escrita durante el espejo) y **consume
    `needsFullReconcile`**: tras un espejo exacto el repo sí conoce todo lo que hay en disco. Con
    cualquier error no toca ninguno de los dos. Guarda de reentrada `mirrorInFlight` (doble clic) y
    cancelación de los `pushTimers` al empezar (como `pushAllNotes`).
- **Metadata:** `METADATA_FILENAMES` = groups.json, **folders.json**, section-colors.json,
  **note-order.json**, templates.json, snippets.json, ui-settings.json (los dos en negrita se pusheaban
  pero NO se pulleaban — bug arreglado con el cambio de formato). `templates.json` (plantillas),
  `snippets.json` (fragmentos del toolbar) y `ui-settings.json` (apariencia + ajustes del editor + el
  interruptor de tareas con agentes, ver `architecture.md`) siguen el mismo patrón simple que note-order: push debounced + pull. ⚠️ La lista
  tiene espejos en `CLOUD_METADATA_FILENAMES` (`cloudSyncLogic.ts`; si el JSON es un array de objetos
  con `id`, valorar también `CLOUD_MERGEABLE_METADATA`), en `RESERVED_ROOT_NAMES` (`main.ts`) y en el
  CLI (`cli/noteflow.js`: `CLOUD_METADATA_FILES` — un test de interop lo compara con el de escritorio —
  y `CLOUD_MERGEABLE_METADATA`; su `METADATA_FILES` de GitHub es más corto: no lleva templates ni
  snippets) — mantenerlas en sync al añadir un JSON raíz.
  **Clientes antiguos:** un desktop/CLI anterior que reciba de Cloud un JSON raíz que no conoce lo salta
  como `unsafe remote path skipped` (error de ese pull, no se reintenta); por GitHub lo ignora (ni lo
  pullea ni lo borra en el espejo).
  **Pull de metadatos (`planGithubMetadataPull`, puro en `electron/githubMetadata.ts`, testeado en
  `tests/electron/githubMetadata.test.ts` + e2e en `githubConditionalSync.test.ts` y
  `tests/sync/metadataSync.test.ts`).** El pull solo hace GET de un json cuyo sha del tree difiere de su
  base — o, con el sha igual, si el fichero **falta en local** (la app nunca los borra: se restaura desde
  el remoto). Con el sha igual a la base y el fichero local distinto de ella (lo cambió otro proceso: el
  CLI sin red, un editor) y sin subida en camino, lo **sube** encima de esa base. Si no, decide según la
  base (la del almacén compartido, ver "Metadatos de raíz con base"):
  - **Con base:** solo cambió GitHub → gana el remoto; cambiaron los dos → **fusión a tres vías**
    (`mergeMetadata`) con el texto de la base (del almacén o pedido por sha) y el resultado se sube; sin
    texto de base, unión de las dos con **lo local ganando** en los choques (es lo que aún no se subió) y la
    versión de GitHub guardada aparte. Desde la etapa 4 la subida es condicionada a esa base, así que el
    residual de antes (una edición dentro del debounce que pisaba sin fusionar una versión remota bajada
    entretanto) ya no existe: se rechaza y el pull la fusiona.
  - **Sin base** — este dispositivo nunca reconcilió ese fichero con este repo: **primer connect**
    (`initiateDeviceFlow` → `pullNotes`, también a un repo que ya usó otro dispositivo), tras
    `disconnectGitHub` + reconectar, el estado perdido, o un json que reaparece en el remoto. Antes ganaba
    el remoto y se perdían **en silencio** los grupos/carpetas/plantillas locales. Ahora sigue **la regla
    del primer pull de Cloud reutilizando su mismo `planMetadataPull`** (`firstPull: true`): copia de lo
    local que se vaya a sobrescribir en `userData/github-metadata-backups/<ISO con ':'→'-'>/` (fuera del
    dir de notas; si la copia falla, **no se sobrescribe** ni se cachea: el siguiente pull lo reintenta),
    los `CLOUD_MERGEABLE_METADATA` (groups, folders, templates, snippets) reciben la **unión por `id`
    prefiriendo el remoto**, y los que no son arrays con `id` (`ui-settings.json`, `section-colors.json`,
    `note-order.json`) toman el remoto (con copia). Si lo que queda en disco **difiere del remoto**, el
    pull lo **sube** (`schedulePushUnguarded`, journalado). Se cachea el sha remoto como base igualmente.
  - Cuando lo local gana un choque sin texto de base, o se pierde un reordenado del remoto, la versión de
    GitHub se guarda en los backups como `<fichero>.remote.json`. Se loguean solo recuentos. Aplica también
    con Cloud activo (el pull inicial del connect de GitHub): unir es estrictamente mejor que sobrescribir.
  ⚠️ Lo que queda: este pull de metadatos de la app escribe sin el lock del fichero y sin escritura atómica
  (los comandos del CLI y los pulls de Cloud sí los usan).
- **Autosync** (`startAutoSync` en `main.ts`; decisiones puras en `electron/githubAutoPull.ts`,
  testeadas en `tests/electron/githubAutoPull.test.ts`; E/S en `githubSync.autoPullNotes`). Mientras
  esté conectado (y Cloud apagado), cada tick: primero drena el journal (`retrySyncJournal`); si quedan
  mutaciones en vuelo, se salta el pull; si no, `autoPullNotes`. El **sync manual**
  (`githubManualPull`: "Sync now" de Settings y el botón de la titlebar) drena y luego hace el pull
  completo (`pullNotes`), sin posponerse por mutaciones en vuelo ni pasar por el atajo del HEAD.
  - **Cadencia adaptativa:** temporizador encadenado (`setTimeout` que se reprograma al acabar cada
    tick, nunca dos ticks a la vez): **15 s** si alguna ventana de NoteFlow tiene el foco
    (`BrowserWindow.getFocusedWindow()`), **5 min** si no (minimizada, bandeja, otra app). Al **ganar el
    foco** (`app.on('browser-window-focus')`) se lanza un tick inmediato, salvo que haya uno en curso o
    el último empezara hace < 5 s (`shouldRunFocusTick`: no en cada alt-tab). `stopAutoSync` sube una
    generación para que un tick que sobreviva a un stop/start no reprograme un segundo bucle.
  - **Comprobación barata del HEAD:** antes del árbol, `GET /repos/{o}/{r}/git/ref/heads/{branch}`
    (`fetchRemoteHead`, sobre `githubRequestWithMeta`, la variante de `githubRequest` que acepta
    cabeceras y devuelve status + ETag) con `If-None-Match: <ETag guardado>`. **304** (no consume rate
    limit) o **200 con el mismo commit** ⇒ no se pide el árbol ni se emite nada (`unchanged`); otro
    commit, sin sha o error (red, 404 rama, 409 repo vacío) ⇒ pull normal, que gestiona cada caso como
    siempre. Si ya hay otro pull en curso (manual, de conflicto, de la elección de origen) el tick se
    retira (`busy`).
  - **Pull completo igualmente** (`planAutoPull` → `full`) si no hay HEAD confirmado (primer tick tras
    arrancar: el estado vive **solo en memoria**), si es de otra conexión (clave
    `owner/repo#rama`, repo sin mayúsculas), si `needsFullReconcile` o el pull inicial no está `ok`, y
    si el último pull completo confirmado tiene **≥ 5 min** (`GITHUB_FULL_PULL_MAX_AGE_MS`, la cadencia
    de antes): así lo que el pull hace además de bajar cambios remotos (limpiar `syncError`, caducar
    notas temporales, catch-up, ops `stale` sin pull de conflicto) nunca espera más que antes. En un
    pull completo el HEAD se lee igual primero (sin ETag), para poder confirmarlo después.
  - **Invariante de "visto":** se guarda el commit + ETag **leídos antes del pull** y solo se confirman
    si ese pull terminó **completo** (`headToConfirm`: sin `errors` ni `incomplete` — árbol truncado,
    puerta de origen, GET transitorio fallido). Un pull fallido o incompleto deja el HEAD sin confirmar
    (el siguiente tick vuelve a hacer pull completo); un tick saltado por mutaciones en vuelo no toca
    nada (el siguiente tick lo reintenta). Un commit que llegue durante el pull es posterior al leído ⇒
    el siguiente tick lo ve. **Nunca** se confirma el commit de un push propio (podría tapar un commit
    ajeno intermedio): tras un push el siguiente tick pide el árbol una vez. `invalidateSeenHead` lo
    olvida (y una época descarta lo que confirmaría un pull que estaba en curso) en `disconnectGitHub`,
    `resetStateStrict` (reseteo del journal/caché de shas: adopción de origen, estado de otro repo) y
    `markNeedsFullReconcile`; cambiar de repo o rama no necesita llamada (cambia la clave).
- **Delete:** `scheduleDelete(relPath)` (sección suelta) y `scheduleDeleteDir(dir)` (lista el
  árbol y borra cada blob bajo `<dir>/` — si el listado viene **truncado** (`truncated: true`, repos
  enormes) `deleteRemoteDirNow` **lanza antes de borrar nada** (`planRemoteDirDelete`, puro): con
  ficheros de la carpeta fuera del listado se borraría a medias y se daría el journal por completado;
  así el `deleteDir` sigue en el journal y la nota queda entera en remoto; usado por borrar nota y
  notas expiradas — estas últimas
  solo justo tras un pull limpio del backend activo, ver `patterns.md` § "Motor de alarmas y notas
  temporales", porque el borrado es incondicional). Ambos se
  journalan antes de ejecutarse y en fallo setean `syncError` y QUEDAN en el journal para retry
  (sin tope de intentos: un borrado remoto perdido = nota que resucita en el siguiente pull). Con
  GitHub activo ambos son **condicionados** (ver "Subida condicionada"): una sección que
  cambió en GitHub no se borra (op `delete` `stale`), y un `deleteDir` sobre una nota cambiada allí no
  borra **nada** — gana la edición remota y la nota vuelve en el siguiente pull.
- **Journal + bases (`electron/syncState.ts` + `userData/sync-state.json` + el almacén compartido):**
  estado LOCAL de durabilidad (deliberadamente fuera del dir de notas — no debe sincronizarse; se limpia en
  `disconnectGitHub()` y cuando el dir cambia de origen (`adoptGithubOrigin`, ver "Origen del dir de
  notas"); escritura atómica con `.bak` (`syncStateFile.ts`); corrupto/ausente degrada a estado vacío,
  nunca bloquea el sync). Dos mapas y un flag:
  - **`ops` (journal de mutaciones remotas pendientes):** cada push debounced se apunta como
    `upsert` **al armar el timer** (sobrevive a cerrar la app durante el debounce) — keyed por
    relPath; `scheduleDelete`/`scheduleDeleteDir` como `delete`/`deleteDir` (este último descarta
    los ops de fichero bajo el dir). Baja al completar con éxito; en fallo queda (`attempts++`).
    `retrySyncJournal(notesDir)` lo drena: upserts releen el contenido ACTUAL de disco (si el
    fichero local ya no existe, se descarta la entrada — el borrado lo cubre su propia entrada),
    deletes se re-ejecutan; **no bumpea `lastSync`** (mismo motivo que `pushPathsNow`). Lo llama
    `main.ts` en cada tick del autosync y en el sync manual ANTES de `pullNotes`, y tras el pull
    inicial OK; gated por `initialPullStatus === 'ok'`. Se **salta los ops `stale`** (subida/borrado ya
    retenidos por la comprobación de tres vías — los resuelve el pull) y los que ya no son el op del
    snapshot (completados o sustituidos mientras drenaba). Un dir con upsert pendiente que **también**
    cambió en GitHub lo resuelve el camino de conflicto del pull (fusión). Si solo cambió el remoto (lo
    local sigue en su base) el pull lo aplica por **avance rápido** (fast-forward) **diga lo que diga
    `updated:`**. La regla de `updated` (LWW por carpeta) solo rige cuando la base es desconocida.
    Un estado leído del `.bak` no aporta borrados pendientes (`journalDropDeletes`). Flags del op en
    GitHub: `stale` (upserts **y** deletes de sección), `conflictCopied` (dedupe de copias) y `recovered`
    (la sección en claro de una nota cifrada ya guardada como copia sin cifrar); `force` es solo de Cloud.
  - **`shas`** = la vista de la app de las **bases** del almacén compartido (`baseView()` → `BaseView`, ver
    "Modelo del sync"): relPath del ancla, de cada sección o de un metadato → blob-sha de la versión de la
    que desciende el disco. Se relee del almacén cuando otro proceso lo movió (`getState`/`lockedState`) y
    se guarda en él con cada cambio (`saveBases`); `sync-state.json` lleva solo una copia (`sharedBases:
    true`) para una app anterior. Se mueve tras cada decisión del pull que deja el disco en esa versión
    **y tras cada subida propia** (PUT o salto por idéntico: `recordPushedBase`, que guarda también el
    texto; un DELETE la borra, `forgetRemoteBase`). Permite el skip sin GET y es la **BASE** de la subida
    condicionada (abajo). Se poda a los paths presentes en el tree, salvo los que este dispositivo subió
    después del listado y los de ficheros que siguen en disco (sin su base, lo que GitHub borró parecería
    nuevo aquí). La lógica de transiciones/decisiones es pura en `syncState.ts` y está cubierta por
    `tests/electron/syncState.test.ts`.
  - **`emptyFileRepairDone` (flag one-shot, ausente = pendiente):** la reparación única de ficheros
    vaciados por el bug de 1 MB ya corrió y restauró todo — ver "Ficheros de más de 1 MB".
- **⚠️ Ficheros de más de 1 MB — la Contents API no los trae (bug de pérdida de datos real,
  arreglado 2026-11).** `GET /repos/{o}/{r}/contents/{path}` (media type por defecto) solo incluye el
  contenido hasta 1 MB: entre 1 MB y 100 MB responde **200 con `content: ""`, `encoding: "none"`** y
  el `sha`/`size` reales (verificado en vivo). Las secciones llevan las imágenes como data URIs
  base64, así que pasan de 1 MB. Antes se decodificaba `content` como base64 → `''`: el pull escribía
  la sección **vacía** y cacheaba el sha real como base, y el siguiente push (base == remoto → `put`)
  subía la versión vacía a todos los dispositivos (le pasó a un usuario).
  - **Lectura:** `getRemoteFile` (app) / `getRemoteFile` (CLI, espejo) devuelve el texto **completo**
    o `null`. Usa el contenido inline solo si es base64 y su longitud en bytes coincide con `size`
    (`decodeContentsApiFile`, puro en `electron/githubContents.ts`); si no, baja los bytes por la
    **Git Blobs API** (`GET git/blobs/{sha}`, base64 hasta 100 MB — `getRemoteBlobContent`) y exige
    que **los bytes** den ese sha (`decodeGitBlob`). Un fichero realmente vacío (`size: 0`) es `''`.
  - **Fail-closed (regla):** nunca se escribe texto vacío/parcial de un fichero remoto no vacío; todo
    `null` es "no reconciliado": el pull no escribe ni cachea. La escritura completa de una carpeta
    (remoto más nuevo) baja **todas** las secciones **antes** de escribir nada; si una falla, la
    carpeta queda intacta e `incomplete` (antes se saltaba la sección en silencio y se cacheaba el
    ancla). Tras las descargas (pueden tardar), re-comprobación síncrona antes de escribir: si este
    dispositivo subió algo a la carpeta desde el listado (`dirMutatedSince`) o el `note.md` local cambió
    desde la decisión (un guardado entre medias), no escribe ni cachea nada e `incomplete`. La
    migración remota v1→v2 no borra un plano que no pudo leer (ver `note-format.md`). El
    CLI: `noteflow pull` igual (baja todo antes de escribir; si falla, error para esa nota) y
    `githubResolveConflictDir` ya devolvía `null` sin tocar nada.
  - **Reparación única (app):** `planEmptyFileRepair` (`syncState.ts`) — en el pull, antes del bucle
    de carpetas y solo con GitHub activo: ficheros del tree (de nota y metadatos) con el local de **0
    bytes**, base cacheada **no vacía** y blob remoto no vacío se re-bajan (por `getRemoteFile`,
    exigiendo el sha del listado), se cachean y se **completa su `upsert` pendiente** (el pull viejo
    podía haber journalado el vacío). Una sección vaciada a propósito y aún sin subir reaparece una
    vez — aceptable frente a perder imágenes. El flag `emptyFileRepairDone` solo se pone con listado
    completo y todos los candidatos restaurados. Mientras falte, **red de seguridad en el push**
    (`shouldHoldBackEmptyUpload` en `upsertRemoteFileNow`): una subida condicionada de contenido vacío
    sobre un remoto no vacío que **sigue siendo la base** se retiene como `RemoteChangedError` (op
    `stale`, se pide pull, que repara). **CLI:** `repairEmptiedFiles` en `noteflow pull` (flag en
    `cli-github-state.json`; **sin** condición de base, porque el pull del CLI nunca guardó base para
    el fichero vaciado) y, hasta que corra, `upsertRemoteFile` **rechaza** subir un fichero vacío
    sobre contenido no vacío en GitHub (`… run 'noteflow pull' once …`, que avisa de que el pull
    restaura el contenido de GitHub y, si el vaciado era intencionado, hay que volver a vaciarlo); el
    CLI tampoco repara con Cloud activo (`githubConditionalActive`, como la app). Lo que ya se subió
    vacío no se recupera solo: el blob anterior sigue en el historial de git (por su sha).
    Tampoco se detecta un dispositivo envenenado cuyo usuario **ya editó** la sección vaciada (local
    no vacío, sin las imágenes): esa edición se sube sin obstáculo — recuperación desde el historial
    de git por el sha del blob anterior.
  - **Timeout:** `githubRequest` (app y CLI) usa un timeout de inactividad de socket
    **escalado con el cuerpo enviado** (`githubRequestTimeoutMs`: 15 s + 1 s por 32 KB, tope 10 min) —
    un PUT de varios MB se escribe de golpe y GitHub tarda en commitearlo. Las descargas siguen en 15 s
    (cada `data` reinicia el temporizador). `githubAuthPost` y las requests de Cloud no cambian.
  - Comparaciones por sha (salto por idéntico del catch-up, `planGithubDirMerge`, base por blob) no
    dependen del tamaño: con el contenido correcto funcionan igual. Tests:
    `tests/electron/githubLargeFiles.test.ts` y `tests/cli/githubMerge.test.ts` (fakes con umbral
    configurable).
- **⚠️ Serialización de mutaciones remotas (INVARIANTE — leer antes de tocar el sync):** la
  Contents API de GitHub **commitea de una en una por rama** (cada PUT/DELETE mueve el HEAD), así
  que dos escrituras/borrados **concurrentes** chocan con un `409/422` por SHA obsoleto. Por eso
  **TODA** mutación remota pasa por una **única cola** (`enqueueMutation` en `githubSync.ts`):
  `upsertRemoteFile`/`removeRemoteFile` son wrappers finos que encolan su trabajo real (`*Now`) y se
  ejecutan **estrictamente secuencialmente**. **Cualquier write/delete remoto nuevo DEBE ir por
  estos dos puntos** (nunca llamar a `githubRequest` con PUT/DELETE en paralelo ni saltarse la
  cola). Ambos **reintentan una vez** ante conflicto (re-fetch del SHA) y tratan `404` como "ya no
  está" (éxito); **nunca traguen un error de borrado en silencio** — si falla, registrar `syncError`
  Y dejarlo en el **journal** para retry (un borrado remoto perdido hace que la nota **reaparezca**
  en el siguiente pull). Además el
  auto-sync pull **se pospone** si `hasPendingRemoteMutations()` (no rehace una nota cuyo borrado
  remoto aún está en cola). Histórico: un borrado/edición múltiple (p. ej. batch en la group
  overview) disparaba N mutaciones concurrentes → 409s silenciosos → notas restauradas; de ahí la
  cola. Mantener este patrón al añadir operaciones que toquen el remoto (notas, grupos, carpetas,
  metadatos).
- **Subida condicionada (QA B3; desde la etapa 1, también sin base).** El bug de origen:
  `upsertRemoteFileNow` hacía GET del sha actual y PUT con él — ese sha es solo el **token de
  concurrencia** de la Contents API, no "la versión que este disco tenía" —, así que una edición hecha
  sobre una versión vieja **pisaba en todas partes** la de otro dispositivo, sin copia ni aviso. Diseño
  (lógica pura en `syncState.ts`, tests en `tests/electron/githubConflict.test.ts`; flujo completo contra
  un GitHub simulado en `tests/electron/githubConditionalSync.test.ts`):
  - **Tres vías por fichero de nota (`<dir>/<file>.md`) y por JSON de raíz:** **B** = base (la versión
    de la que desciende el disco, del almacén compartido), **R** = sha en GitHub ahora (GET de la Contents
    API en el push, tree en el pull; `null` = ausente), **L** = sha del contenido local.
    `planConditionalUpsert`: R = L → `identical` (sin PUT); R ausente o R = B → `put`; si no →
    **`conflict`**, también con **base desconocida** (nada dice que este disco tuviera esa versión; antes de
    la etapa 1 subía encima) y también si lo que se sube **es** la base (reenviar una versión vieja
    revertiría el cambio remoto). Excepción a «R ausente → `put`»: un fichero de nota que **tenía** base y
    GitHub ya no tiene (404) se retiene para el pull (su sección se borró allí: el pull decide si el borrado
    se queda o gana la edición y se vuelve a listar; una nota borrada entera vuelve entera,
    `restoreRemoteDir`).
  - **Solo con GitHub como backend activo** (`isConditionalMutation`: no forzado, fichero de nota o JSON
    de raíz y `!isCloudSyncEnabledFailClosed()`, evaluado al **ejecutar** la mutación). README y marcador:
    incondicionales. Con Cloud activo GitHub es el espejo de solo escritura: subidas incondicionales,
    `mirrorToGitHub` forzado (`force: true`) y el pull sin camino de conflicto
    (`conflictsAllowed = shouldRefreshSections(...)`).
  - **Push** (`upsertRemoteFileNow`, dentro de la cola serializada): (1) **comprobación de disco**: si el
    fichero en disco ya no es el contenido capturado (o no existe) → `'superseded'`: sin PUT, sin tocar el
    journal, sin error (una edición posterior arma su propio timer; un pull que resolvió la carpeta escribió
    otra versión); se repite justo antes del PUT (un pull de este proceso o del CLI puede haber movido disco
    y base durante las peticiones). (2) Un `note.md` que deja de listar secciones cuyo borrado GitHub no ha
    confirmado → `'held'` (borrar primero, § "La edición gana al borrado"); uno que deja una sección que
    volvió a existir en GitHub (`dropsSectionBackThere`) → retenido. (3) `planConditionalUpsert`. Antes de
    decidir, una versión de GitHub que este disco envió sin ver la respuesta se adopta como base
    (`adoptSentVersion`, registro `sent`). Un `note.md` rechazado cuyo único cambio son los sellos
    `updated` se asienta sin pull (`settleRefusedAnchor` → `settleAnchorUpload`: `done` o una subida más con
    el `updated` máximo, hasta 3 intentos por 409/422) y el disco toma el `note.md` asentado
    (`writeSettledAnchor`, solo si sigue siendo el que se subió). (4) Antes del PUT se apunta en `sent`; un
    4xx lo quita; tras el PUT, la base (`recordPushedBase`, con el texto) — salvo que el asiento del
    `note.md` diga que GitHub cambió otra cosa (`holds` false): entonces la base se queda y la trae el pull.
    Un `note.md` propio que aterriza quita las marcas `revived` que lista (`settleRevivedByUpload`). El
    reintento por 409/422 re-entra y re-evalúa.
  - **Al retenerse** (`holdBackForRemoteChange`): el op se marca `stale` (`journalMarkStale(…, op)`; se
    re-crea si faltaba), **sin** `syncError` ni bump de `lastSync`, y se avisa a `main.ts`
    (`onRemoteConflict`) que lanza un **pull de GitHub en ~3 s** (debounced; solo con GitHub activo y el pull
    inicial OK; se re-arma mientras haya mutaciones en vuelo). Un borrado de sección retenido retiene
    también el `note.md` que ya no la lista. El drain **se salta** los ops `stale`; una nueva edición local
    re-registra el op y le quita el `stale`.
  - **Borrados**: sección (`removeRemoteFileNow`) con `planConditionalDelete` (se borra si GitHub sigue en
    la base o en lo que el disco tenía al borrar, `SyncJournalOp.disk`; si no → `stale`); si el fichero
    volvió a este disco (otro proceso tomó la versión remota) tampoco se borra. `deleteDir`
    (`deleteRemoteDirNow`) lanza **antes de borrar nada** si algún blob de la carpeta no es ni su base ni lo
    que el disco tenía (`remoteDirChangesSinceBase`) → `handleDeleteDirConflict` completa el `deleteDir` y
    **borra las bases de la carpeta**, así que el siguiente pull (pedido al momento) la vuelve a bajar
    entera: la edición remota gana al borrado local. Los blobs se borran luego forzados, el `note.md`
    primero; si su DELETE falla, se para (P2), y si alguien repone el `note.md` a mitad, se reponen las
    secciones ya borradas (`undoRemoteDirDelete`). Los borrados del espejo siguen forzados.
  - **Pull — camino de conflicto** (por carpeta remota, tras `shouldPullSkipDir` y **antes** del skip por
    caché; solo si la carpeta existe en local): se evalúa solo cuando algún blob listado difiere de su base
    (o una base desapareció del tree) o hay un op `stale` bajo la carpeta — cero lecturas de disco en el
    estado estable. Se toman todos los ficheros (tree ∪ bases ∪ disco) con sus tres shas
    (`dirThreeWayShas`); los que en local ya **son** el blob listado se **adoptan** como base sin petición.
    `planGithubDirConflict` decide **conflicto** (op `stale` o algún conflicto de tres vías — no necesita
    journal: cubre ediciones del CLI con la app cerrada) o **fast-forward** (algún fichero con base cambió
    en remoto y todo fichero local sigue en su base, ya es igual al remoto, o no existe y no tiene base).
    `resolveRemoteDirConflict`: (0) mutaciones propias en vuelo → aplaza (`incomplete`); (1) GET del ancla y
    de cada sección remota, y de los textos de base de los ficheros en conflicto (del almacén o por sha;
    `readBase`); un fallo, una lectura desfasada de un PUT propio, una versión enviada cuyo autor no se puede
    saber o un fichero leído con **otro sha que el del listado** → aplaza, sin tocar nada. (Se leen uno a uno:
    un comando que escribe entre dos lecturas mezclaría versiones de la nota, y el paso 3b pondría en
    `agent.md` el estado de una línea vieja; C3-R4. Tras 3 aplazamientos seguidos por eso
    (`MIXED_READ_DEFERRALS`, por carpeta y en memoria), la carpeta se lee por los shas del listado —cada blob
    por su sha—: una versión coherente, quizá algo más vieja que la de ahora, contra la que se condicionan las
    subidas. El pull de GitHub del CLI también aplaza en `githubPullMergeDir`: lo dice
    (`<carpeta>/ changed on GitHub while it was read — run 'noteflow pull' again`), no la cuenta como bajada
    (`unpulled`) y el pull previo de un comando `task` lo avisa como un pull incompleto.) Un fichero **sin base** cambiado en los dos lados se toma por no tocado
    aquí solo si nada dice que se editó (sin subida pendiente y `note.md` no más nuevo que el último sync) y
    su contenido local es uno que GitHub tuvo; si no, dos vías. Un blob de base que GitHub no tiene (404)
    cuenta como base desconocida; uno que no se puede leer ahora, aplaza (I5). (2) **Todo síncrono y bajo el
    lock de la nota desde aquí** (`withNoteLockNow`; ocupado → aplaza): relee la carpeta y las bases
    (`lockedState`; almacén ilegible, bases movidas desde el listado o Cloud activado a mitad → aplaza) y
    **re-planifica**. **Conflicto** → `mergeGithubConflictDir` → `planGithubDirMerge` (puro,
    `electron/githubMerge.ts`): adapta los shas al **mismo planificador que Cloud** (`planThreeWayDir`, con
    seqs sintéticas) — secciones con `mergeSectionText`, `note.md` con `mergeAnchors`, `agent.md` con
    `mergeAgentDoc`, la edición gana al borrado (`keep-local`, marca `revived`, `keepAliveSections`); se
    escribe el resultado (borrados y escrituras), los blobs remotos pasan a ser las bases, se completan los
    ops de la carpeta, un fichero remoto que la fusión dejó borrado aquí se apunta como `delete` (el drain lo
    borra contra la nueva base) y **todo lo que acaba distinto de GitHub se re-sube** por
    `schedulePushUnguarded` (secciones antes que el `note.md`). Un fichero local que existe pero no se lee
    (EBUSY de OneDrive/antivirus) → no se fusiona: camino histórico, nunca "borrado aquí". Con marcas →
    aviso `SyncStatus.conflictMerges`; las marcas nombran al **equipo que fusiona** y la hora
    (`githubSync.setConflictMarkerLabels`). **Camino histórico** (sin fusión: ancla cifrada, ilegible o
    ausente en un lado, fichero ilegible, fusión que lanza): candidatos a copia = ficheros locales cambiados
    desde su base (o sin base), ninguno si todos los upserts pendientes ya están `conflictCopied`;
    `planConflictCopy` contra el contenido remoto; si hace falta, `writeConflictCopy`, se sube y se avisa;
    luego se escribe la carpeta remota entera (ancla primero), se borran las secciones locales que el remoto
    no tiene (un `agent.md` local se queda salvo que se borrara allí) y se toman los shas remotos como base.
    **Fast-forward**: la misma escritura, sin copia — salvo que el `note.md` de GitHub deje de listar una
    sección viva con prueba de edición (`dropsLiveSection`): entonces se fusiona. Un op `stale` de una
    carpeta que ya **no existe** en el remoto (listado completo) pierde el flag (`journalClearStale`): el
    drain la re-sube (la edición local gana al borrado remoto) en vez de quedar atascado.
  - **Pushes propios durante un pull:** el pull lista el tree una vez y trabaja un rato; un PUT propio
    que aterriza entretanto mueve su base mientras el listado aún muestra el blob anterior. Cada mutación
    propia sube un contador por ruta y por carpeta (`noteOwnRemoteMutation`); el pull (y
    `deleteRemoteDirNow`) captura el contador antes del listado y **no evalúa conflictos ni mueve bases**
    de nada mutado después (`cachePulled`, `dirMutatedSince`). Lo mismo con lo que movió **otro proceso**
    (el CLI) desde el listado (`readListingBases`, I4). Y una lectura desfasada de GitHub — el árbol o la
    Contents API devolviendo aún el blob que un PUT propio acaba de reemplazar, hasta 60 s
    (`replacedShas`) — aplaza la carpeta y evita que la regla de borrado toque una nota recién subida.
  - **Aviso**: el mismo que Cloud (ver "Botón de sync de la titlebar"); `SyncStatus.conflictCopies`,
    `unencryptedCopies` y `conflictMerges`, solo en memoria, acumulados hasta *Dismiss*, se limpian en
    `disconnectGitHub()`.
  - **Residuales (asumidos):** sin ninguna base de la carpeta (primera conexión, estado perdido) rige la
    regla LWW por `updated:`; una versión enviada cuyo autor no se puede averiguar (A → B → A fuera de la
    ventana de fechas) da a lo sumo una fusión de más; el ancla y las secciones se suben en commits
    separados, así que si una sección pasa la comprobación y el ancla no, el remoto queda con la sección
    nueva y el ancla de allí hasta la fusión (nada se pierde); el camino de conflicto no mira `updated:`.
    El **CLI con GitHub** sube y fusiona igual (§ "El CLI con GitHub").
- **Repo:** se crea automáticamente con `private: true` + `auto_init: true` si no existe.
- **initialPullStatus** (`pending|ok|failed`) gatea pushes hasta que el primer pull tenga éxito. Se
  queda en `pending` mientras haya una elección de origen pendiente (ver "Origen del dir de notas").
- **Catch-up de subida (`flushPendingLocalChanges`) — dos niveles de filtro:**
  1. **Puerta por carpeta:** se salta la nota cuyo `note.md updated <= lastSync` (o cuyo `updated` no
     sea parseable). Es lo único que distingue "hay algo que subir": el timestamp **no dice qué
     sección cambió**, así que selecciona la carpeta ENTERA.
  2. **Filtro por fichero (blob sha):** dentro de la carpeta se salta cada `.md` cuyo
     `gitBlobSha(contenido en disco)` coincida con el sha del **tree que el pull ya trajo** — se le
     pasa el `treeShaByPath` de `pullNotes` (`remoteHasContent` en `mirrorPlan.ts`, puro y testeado),
     así que **cero requests extra**. Sin él, editar el título de una nota de 8 secciones encolaba 9
     pushes de los que 8 eran no-ops (y, antes de la guarda de `upsertRemoteFileNow`, 8 commits
     vacíos). ⚠️ **Nunca se salta por falta de datos**: sin mapa de shas, con el path ausente del
     tree o si falla la lectura ⇒ se encola (saltar sería perder un push).
     Al saltar un fichero se **da de baja su `upsert` journalado** (mismo razonamiento que la pasada
     `unchanged` de `mirrorToGitHub`): la intención está satisfecha y dejarla colgada desarmaría para
     siempre la regla de borrado local de ese dir (`shouldDeletionRuleSkipDir`). La función devuelve
     si el journal cambió y `pullNotes` lo persiste con el resto del estado.

  Con esto un guardado real sigue costando **2 commits** (`note.md` + la sección tocada): el push por
  la Git Data API (blobs→tree→commit, 1 commit por guardado) está **descartado por ahora**.
- **Migración remota:** `migrateRemoteToV2IfNeeded(notesDir)` — ver `note-format.md` § "Migración v1 → v2".

### Versiones propias (falso conflicto del 2026-11-24)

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
- **(2)** el registro persistente **`sent`** del almacén (§ "Modelo del sync"): una versión que este disco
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

### Lado renderer: un pull con la nota abierta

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
  sobre la versión del disco en vez de pisarla (`patterns.md` § "Guardado cifrado condicionado"). Vale
  igual para GitHub y Cloud: la carrera está en el renderer. La regla de copia de conflicto de las notas
  cifradas no cambia: sigue aplicándose cuando el guardado local llegó al disco **antes** del pull.
  Las notas sin cifrar van condicionadas por fichero (`expectFiles`; `patterns.md` § "Guardado
  condicionado de notas sin cifrar"): un pull que aterriza justo antes de un guardado se rebasa igual.
