# Sync: backend activo (`SyncProvider`) y estado del sync

- [Interfaz `SyncProvider` y backend activo](#interfaz-syncprovider-y-backend-activo)
- [Sync manual y estado del botón de sync](#sync-manual-y-estado-del-botón-de-sync)
- [Aviso de copias y fusiones con conflicto](#aviso-de-copias-y-fusiones-con-conflicto)
- [Historial de actividad](#historial-de-actividad)
- [Cloud en el proveedor](#cloud-en-el-proveedor)
- [Subir lo pendiente antes de una captura del historial](#subir-lo-pendiente-antes-de-una-captura-del-historial)
- [Hueco conocido: CLI con Cloud y app con GitHub](#hueco-conocido-cli-con-cloud-y-app-con-github)

Lo común a los dos backends (bases, fusión, borrados, coordinación con el CLI) está en
`.agents/context/sync.md`; el CLI con GitHub, en `.agents/context/sync/cli-github.md`.

## Interfaz `SyncProvider` y backend activo

`electron/syncProvider.ts`. `main.ts` no llama a `githubSync` en duro en el flujo de escritura de notas:
enruta por `getActiveSyncProvider()`, que devuelve **NoteFlow Cloud si `settings.cloudSync.enabled`
(prioridad), GitHub en caso contrario**. Los dos backends son **mutuamente excluyentes** y esta función es
la única fuente de verdad (el tick del autosync de GitHub se salta si Cloud está habilitado). Cómo lo
muestra Ajustes → Sync: `.agents/context/cloud/settings.md` § "Settings UI".

- **Superficie:** `isConnected`, `schedulePush`, `pushPathsNow`, `scheduleDelete`, `scheduleDeleteDir`,
  `pullNotes` (mismo shape de resultado en los dos), `retrySyncJournal`, `hasPendingRemoteMutations` y
  `planLiveCatchUp`. Los dos adapters son finos y delegan 1:1. Lo específico de cada backend (Device Flow,
  migración remota v2, claves E2EE/unlock) queda fuera de la interfaz: sus IPC propios llaman a los módulos
  directamente.
- **Exclusión mutua = enrutado, no «GitHub no escribe nunca».** Con Cloud activo, `sync:pull` se rechaza en
  `main.ts` (`error: 'cloud-enabled'`) y el «Sincronizar ahora» de Ajustes → Sync solo lo ofrece la tarjeta
  del backend activo. Motivo: un pull del repo pausado podía resucitar notas borradas bajo Cloud. Los demás
  pulls de GitHub (tick del autosync, arranque, `sync:pull-active`) también se saltan con Cloud activo,
  **excepto** el pull inicial de `initiateDeviceFlow` al conectar GitHub: sin decidir en main; la UI no
  ofrece conectar GitHub con Cloud activo (`GitHubSetup` con `cloudEnabled` es solo informativo y pide
  apagar Cloud primero).
- La única forma de refrescar el repo con Cloud activo es **«Espejar en GitHub»** (`mirrorToGitHub`), que
  lo deja exacto (`.agents/context/sync/github-mirror.md`).
- **Cerrar sesión de la cuenta NoteFlow apaga Cloud** (`disableCloudSync()`, que conserva
  `lastSync`/`pullSeq`/diario) y así libera la exclusión: GitHub vuelve a sincronizar solo en su siguiente
  tick si estaba conectado. Sin ese apagado la app se quedaba sin ningún backend activo (Cloud sin sesión no
  sincroniza y GitHub seguía «Paused»). Lo mismo cuando la app **confirma** (fetch fresco de entitlements)
  que la suscripción Cloud caducó con la sesión iniciada. Lógica pura de la transición:
  `electron/accountTransition.ts` (`.agents/context/cloud/settings.md` § "Cerrar sesión").
- `sync:pull` (GitHub puro) se mantiene para Ajustes → Sync.

## Sync manual y estado del botón de sync

El botón de sync de la titlebar (`SyncStatusButton.tsx`, montado por `TitleBar.tsx`) no está cableado a
GitHub: lee `sync:get-active-status` (`getActiveSyncStatus()` de `syncProvider.ts`, espejo de
`getActiveSyncProvider()`) mediante `src/components/useActiveSyncStatus.ts`, que comparte con la tarjeta de
estado de Ajustes → Sync. La prioridad del estado mostrado es lógica pura en `src/lib/syncStatus.ts`.

- **El sync manual no es solo un pull: también drena el diario** (lo pendiente de subir o borrar).
  `sync:pull-active` va al backend activo: Cloud (`cloudManualSync`, también `cloud:pull`) corre el **mismo
  ciclo** que el autosync (`runCloudSyncCycleOnce` vía el runner single-flight); GitHub (`githubManualPull`,
  también `sync:pull`) drena el diario y luego hace pull, como el tick. Motivo: si solo hiciera pull, el
  diario esperaba al tick y el pull OK limpiaba `syncError`, así que la UI decía «Synced» con subidas
  pendientes.
- El botón se muestra cuando **cualquier** backend está `active` (un usuario solo-Cloud también necesita
  sync manual).
- **Refresco:** se suscribe a `sync:status-changed`, `cloud:status-changed`, `notes-updated` y
  `sync:push-state`, y refresca en **cada** cambio de push-state (no solo en `idle`), para que el contador
  de pendientes vaya al día. Trampa: el paso a `idle` se aplica **junto con** el status re-leído; bajar
  `pushing` antes mostraría un instante el status anterior, cuyo diario aún cuenta la subida recién
  aterrizada, como «Not uploaded». Un `pushStateRef` evita pisar un `pushing` llegado entretanto.
- La línea de identidad del pie del sidebar (`stores/identityStore.ts`) también lee
  `sync:get-active-status`, pero solo `backend` + repo, y solo refresca con `sync-auth-complete`,
  `sync:status-changed` y `cloud:status-changed`: por eso `sync:disconnect` emite `sync:status-changed`.
- **Dos contadores de pendientes:**
  - `pendingUploads` = subidas y borrados **en vuelo** (`pendingPushFiles` + `pendingRemoteDeletes` de
    `main.ts`); las ediciones aún dentro del debounce de 5 s no cuentan.
  - `pendingChanges` = entradas del **diario** del backend activo (subidas o borrados fallidos, `stale` o en
    vuelo) menos los ficheros con timer de debounce vivo (`countPendingChanges` de `syncState.ts`).
    Sobrevive a un push fallido y a un pull OK que limpia `syncError` → estado **`unsynced`** («Not
    uploaded») en vez de «Synced». La tarjeta muestra `max(pendingChanges, pendingUploads)`.
- `autoSyncIntervalMs` es el intervalo **vigente** del bucle (GitHub: `githubAutoSyncDelayMs(foco)`, 15 s
  con una ventana enfocada y 5 min si no; Cloud: `CLOUD_AUTO_SYNC_INTERVAL_MS`). `cloud.realtimeConnected`
  no tiene evento propio: la tarjeta re-lee el status al abrirse y cada 30 s.
- **Indicador «pushing» en los dos backends:** `applyNoteWrite` engancha los callbacks `onStart/onComplete`
  de `schedulePush` del proveedor activo (y el push durable de las tools del chat) a `pendingPushFiles`.
- **Borrados remotos en vuelo:** los borrados (nota borrada, también desde las tools del chat; nota temporal
  expirada; sección eliminada) pasan por `scheduleRemoteDelete` de `main.ts`, que los marca en
  `pendingRemoteDeletes` (`trackInFlight` de `syncCycle.ts`) mientras el backend está conectado. Motivo:
  `scheduleDelete`/`scheduleDeleteDir` apuntan el op en el diario **síncronamente** y los backends no emiten
  status al terminar un borrado, así que sin esto el botón quedaba ámbar («Not uploaded») hasta el siguiente
  evento. Es un set aparte de `pendingPushFiles` para que un borrado que termina no borre la subida en vuelo
  de la misma ruta.

## Aviso de copias y fusiones con conflicto

`ActiveSyncStatus.conflictCopies` (de nivel superior, no dentro de `cloud`) lleva el aviso del backend
**activo**, sea Cloud (`CloudSyncStatus.conflictCopies`) o GitHub (`SyncStatus.conflictCopies`): punto ámbar
en el botón y bloque con los títulos y *Dismiss* en la tarjeta, igual para los dos. En el mismo bloque van
`conflictMerges` (notas fusionadas con marcas ⚠️) y `unencryptedCopies` (la edición que otro dispositivo
hizo en claro a una nota que se cifró aquí, guardada como nota aparte **sin cifrar**, `sync.unencryptedCopy`
de `electron/i18n.ts`; el aviso dice que esa copia no está cifrada; `.agents/context/sync.md` § "La edición
gana al borrado", regla 7). *Dismiss* llama a `sync:dismiss-conflict-copies`, que limpia los tres avisos de
**los dos** backends. El tipo y el lado disco de la copia son compartidos (`electron/conflictCopy.ts`).

## Historial de actividad

La mini gráfica de barras de la tarjeta (`history`). Lógica pura en `electron/syncHistory.ts`.

- Buffer circular **solo en memoria** (vacío en cada arranque) de hasta 24 `{at, files, ok}`, uno **por
  backend** (`getSyncHistory()` en `githubSync.ts`/`cloudSync.ts`; el status lleva el del backend activo,
  así que un pull manual de GitHub con Cloud activo no ensucia la gráfica de Cloud).
- **Cobertura:** cada pull registra una entrada aunque mueva 0 ficheros (los ticks de GitHub que se cortan en
  la comprobación del HEAD no registran nada); con el pull completo al menos cada 5 min, 24 entradas cubren
  solo **~las últimas 2 h**. Por eso «X files today» **no suma el ring**: el mismo registro lleva un total
  acumulado del día local (`filesToday`, `getSyncFilesToday()`), que tampoco se persiste («hoy en esta
  sesión»).
- **Qué cuenta `files`:** subidas = mutaciones remotas que **llegaron de verdad** (GitHub: 1 por PUT/DELETE
  en los wrappers serializados `upsertRemoteFile`/`removeRemoteFile`; un PUT saltado por contenido idéntico
  o un DELETE de algo ya borrado cuentan 0. Cloud: 1 por fila en `pushSingleFile`, N filas en
  `removeRemotePaths`/`deleteRemoteDirNow`, vía `trackActivity`). Bajadas = al final de `pullNotes`, los
  ficheros que el pull **cambió en disco** (metadatos incluidos). Al estar en los primitivos cubre todos los
  caminos (push con debounce, `pushPathsNow`, drenaje del diario, catch-up del pull, espejo, borrados).
- **`ok`:** una mutación que lanza registra `ok: false` con 0 ficheros; un pull con `errors` (o sin
  token/claves) también.
- **Sin entradas espurias:** las operaciones que caen en el mismo minuto de reloj (bucket fijo
  `SYNC_HISTORY_BUCKET_MS`, no ventana deslizante) se funden en una entrada (ficheros sumados, `ok` = AND,
  `at` = la última): una barra por minuto. Un pull sin cambios deja un «stub» de 0 ficheros: el latido.

## Cloud en el proveedor

`electron/cloudSync.ts` sigue el mismo modelo que GitHub contra Supabase con E2EE, con lápidas en vez de
borrado por ausencia, sin cola de mutaciones y con pull incremental por `seq` (número de cambio que asigna
el servidor, no la hora de edición). Detalle del motor: `.agents/context/cloud/engine.md`. Lo que debe
seguir siendo cierto visto desde el proveedor:

- **Diario propio** en `userData/cloud-sync-state.json`, con las transiciones puras de `syncState.ts`;
  nunca el `sync-state.json` de GitHub.
- **Borrado de una nota entera:** el listado que usa pagina por keyset sobre `seq` (un GET capado dejaba la
  nota sin lápida y el `deleteDir` se daba por hecho). La lápida de un `note.md` borra la carpeta local
  **solo si todos sus ficheros siguen en su base** (`tombstonedDirState` = `at-base`), bajo el lock de la
  nota y comprobando que nada cambió desde la decisión; si no, la nota vuelve entera
  (`.agents/context/sync.md` § "La edición gana al borrado", regla 6).
- **Integridad del pull incremental:** el watermark avanza con `nextPullSeq` = máxima `seq` de **todas** las
  filas de la consulta. Las filas que fallan al aplicarse, no descifran o se aplazan (lock de nota ocupado,
  almacén de bases ilegible, un JSON de raíz que espera sus bases) entran en el **retry set**
  `settings.cloudSync.pullRetry`, escrito en el **mismo** `patchSettings` que avanza `pullSeq`, y cada pull
  las vuelve a pedir. Indescifrables: se abandonan tras 5 intentos; fallos al aplicar: tras 50; ruta
  insegura: nunca se reintentan. Con el retry set no vacío el estado de Cloud muestra un error aunque un
  push limpie `syncError`, y el espejo a GitHub se bloquea (`hasPendingPullRetries`).
- **Subidas condicionadas** (RPC `cloud_upsert_file_v2`): rechaza (`stale`) si la fila del servidor ya no
  está en la `seq` base del fichero. Sin base, un JSON de raíz o un `agent.md` suben con `p_base_seq = 0`
  («que no haya ninguno»); una sección o un `note.md` sin base, con la regla de `updated_at`. Servidor sin
  esa RPC → `cloud_upsert_file` el resto de la sesión.
- El ciclo hace **pull (y emite su resultado) antes de drenar el diario**, y las subidas de **un mismo
  fichero van en serie**.
- **El CLI** tiene su propio cliente Cloud headless (`noteflow cloud …`, con sesión y cursor propios en
  `settings.cliAccount`/`cliCloud`, y la misma prioridad Cloud > GitHub): `.agents/context/cloud/cli.md`.

## Subir lo pendiente antes de una captura del historial

Antes de restaurar una versión, el panel de historial guarda en el historial el texto **actual** de la
sección (IPC `cloud:versions-snapshot` → RPC `cloud_snapshot_file`; `.agents/context/cloud/versions.md` §
"Captura antes de restaurar"). La RPC copia la fila **del servidor**, así que antes
`cloudSync.flushPathForSnapshot` sube lo que este dispositivo tenga pendiente de ese fichero. Decide la
función pura `planSnapshotFlush` (`cloudSyncLogic.ts`, tests en `tests/electron/cloudSnapshotFlush.test.ts`).

- **La captura nunca fuerza una subida:** reutiliza `pushPathsNow` (diario, marca `stale` y la subida
  condicionada normal), sin camino propio; solo va forzada si la op del diario ya lo era.
- Salidas: `clean` (nada pendiente), `uploaded` (subido ahora), `disabled` (Cloud apagado o sin configurar,
  o fichero `localOnly`), `gated` (puerta de push cerrada), `stale` (el servidor tiene una versión que este
  dispositivo no ha bajado), `forbidden` (sin suscripción), `failed` (red o servidor, un borrado pendiente
  de esa ruta, o una subida en vuelo que no terminó en 30 s: si hay una en vuelo, primero la espera).
- Cualquier salida distinta de `clean` o `uploaded` es un error de la captura (`sync-off`, `sync-pending`,
  `no-subscription`…), y el renderer **no** sustituye en silencio: ofrece restaurar como sección nueva o
  sustituir igualmente.

## Hueco conocido: CLI con Cloud y app con GitHub

Sobre el mismo `settings.json` (Windows): un pull de Cloud del CLI deja en disco notas que no están en el
repo de GitHub, y la app solo desactiva su regla de borrado si `cloudSync.enabled`
(`isCloudSyncEnabledFailClosed` de `githubSync.ts` no mira `cliCloud`). No se borra nada: la regla solo
borra una carpeta ausente del remoto si **todos** sus ficheros siguen en su base de GitHub, y esas notas no
tienen base, así que la app las **sube** al repo (`restoreRemoteDir`). Efecto que queda: el repo de GitHub
recibe notas que el usuario sincroniza por Cloud. Arreglo sugerido (sin implementar):
`isCloudSyncEnabledFailClosed` devuelve true también con `cliCloud.enabled === true`, y el CLI marca
`githubSync.needsFullReconcile` en `cloud login` y `cloud logout`.
