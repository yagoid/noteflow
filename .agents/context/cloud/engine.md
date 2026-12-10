# NoteFlow Cloud: motor de sync (subidas, borrados, ciclo y cuenta)

- [Sync engine: alcance](#sync-engine-alcance)
- [Lo que es distinto de GitHub a propósito](#lo-que-es-distinto-de-github-a-propósito)
- [`updated_at` por fila](#updated_at-por-fila)
- [Clave de nota por carpeta](#clave-de-nota-por-carpeta)
- [Subidas condicionadas](#subidas-condicionadas)
- [Borrados con lápidas (deletes = tombstones)](#borrados-con-lápidas-deletes--tombstones)
- [Journal y puerta de push](#journal-y-puerta-de-push)
- [Orden del ciclo](#orden-del-ciclo)
- [Tiempo real](#tiempo-real)
- [Dueño de la cuenta](#dueño-de-la-cuenta)
- [Origen del dir de notas](#origen-del-dir-de-notas)

## Sync engine: alcance

`electron/cloudSync.ts` + lógica pura en `electron/cloudSyncLogic.ts` (tests en
`tests/electron/cloudSync.test.ts` y vecinos `cloud*.test.ts`). `main.ts` enruta por la interfaz
`SyncProvider` (`.agents/context/sync/provider.md`): **Cloud y GitHub son mutuamente excluyentes**; con
`cloudSync.enabled`, Cloud tiene prioridad y el loop de GitHub se salta (GitHub queda como espejo manual).

Mismo modelo «fichero por ruta relativa» que GitHub. Lo común a los dos backends (base por disco, fusión
por ítems, la edición gana al borrado, metadatos de raíz, coordinación app ↔ CLI) está en
`.agents/context/sync.md`; el pull, la fusión en tres vías y las copias de conflicto de Cloud, en
`.agents/context/cloud/pull.md`.

## Lo que es distinto de GitHub a propósito

- **Sin cola de mutaciones:** Postgres admite upserts concurrentes; la serialización de GitHub es un
  apaño de la Contents API. Lo que sí va en serie son las subidas de **un mismo fichero**
  (§ "Subidas en serie por fichero").
- **Borrados con lápidas**, no por ausencia (§ "Borrados con lápidas (deletes = tombstones)").
- **Journal propio** en `userData/cloud-sync-state.json` (los dos backends no deben reproducirse ops
  mutuamente); sin sha-cache (el pull incremental ya evita trabajo).
- Textos de base: Cloud solo tiene los guardados (GitHub puede pedir el blob por sha).
- Las notas solo-locales (`localOnly: true`) ni se suben, ni se apuntan en el journal, ni reciben lápida,
  ni entran en la primera subida del corpus (`.agents/context/sync/edge-cases.md` § "Notas solo-locales").

## `updated_at` por fila

- `note.md` → su `updated:` del frontmatter. Un `.md` de sección → el `updated:` del **ancla de su carpeta**,
  leído de disco al subir: todas las filas de una versión llevan el mismo sello, que es lo que permite a la
  regla de secciones sueltas reconocer «misma versión». JSON de raíz → hora de escritura (también es el
  fallback).
- Trampa: la lápida (`PATCH deleted=true`) pone `updated_at` = hora del borrado, no el `updated` de la nota.
  Varias reglas del pull cuentan con ello.

## Clave de nota por carpeta

Cache en memoria `dir → noteKey`, sembrada por los pulls y poblada bajo demanda (GET del `key_ct` del ancla
remota); una nota nueva recibe clave fresca. Los JSON de raíz usan clave propia por fila. La cache se vacía
siempre que cambia la DEK en uso (se compara una huella sha-256; nunca se guarda otra copia de la DEK): las
claves de nota de una DEK nunca se envuelven con otra.

## Subidas condicionadas

### Contrato del servidor

- **`cloud_upsert_file_v2`** (0014; `p_path_key, p_path_ct, p_content_ct, p_key_ct, p_updated_at,
  p_base_seq, p_anchor_key` → `bigint`): con `p_base_seq` escribe solo si la fila actual (**lápida
  incluida**) no existe o su `seq = p_base_seq`; con `null`, la regla de la 0011. Devuelve la `seq` asignada
  o **`null` si es stale**.
- **`cloud_upsert_file`** (0011, → `boolean`): `newest` = máximo `updated_at` de la fila y de
  `p_anchor_key` (**lápidas incluidas**: su `updated_at` es la hora del borrado); si `newest > p_updated_at`
  → `false` sin escribir; si no, upsert con `deleted = false` → `true`. Los empates se aceptan (re-subir la
  misma versión es idempotente).
- Las dos son `security invoker` (rige la RLS de `files`: sin entitlement → 403), `search_path = ''`, toman
  el advisory lock por usuario y solo `authenticated` tiene `EXECUTE`.

### Cliente (`uploadFileRow`)

- Filas de nota y JSON de raíz no forzados → v2 con `p_base_seq` = la base de lo que el disco tiene **al
  enviar**. Sin base: `0` para un JSON de raíz o un `agent.md` («que no exista ninguno»), `null` para el
  resto. Una sección pasa como `p_anchor_key` el HMAC de `<dir>/note.md`.
- `classifyBaseUpsert`: número → subida + nueva base; `null` → stale; 404/`PGRST202` → la 0011 el resto de
  la sesión y, si tampoco existe, upsert directo (cada fallback avisa una vez); 403 → error de suscripción +
  `entitlementBlocked`. Una subida que no devuelve `seq` (0011, forzada) borra la base del fichero; el
  siguiente pull la repone con el eco.
- **Forzadas** → upsert directo (`POST /rest/v1/files?on_conflict=user_id,path_key` +
  `Prefer: resolution=merge-duplicates`).
- Un reintento ante error de red, timeout (15 s) o 5xx (`restWithRetry`). Trampa: si el primer intento sí se
  confirmó, el reintento sale stale contra su propia fila; lo resuelve el reconocimiento de versiones propias
  (`.agents/context/cloud/pull.md` § "Versiones propias en el pull").

### Stale

- No es un error: sin `syncError`, `lastSync` no se mueve, 0 ficheros en la actividad. El op `upsert`
  **se queda** en el journal marcado `stale` (`journalMarkStale` solo marca un op que exista, nunca lo crea),
  porque sigue siendo una edición local que el servidor no tiene y los guards de borrado deben verla.
- `retrySyncJournal` se salta los ops stale (se rechazarían otra vez); los resuelve el pull. Una edición
  local nueva re-registra el op y le quita `stale`.
- Un **borrado** de sección rechazado (la fila allí no es una versión de este disco, `remoteEditBeatsDelete`)
  también queda stale: retiene el `note.md` que ya no la lista hasta que el pull trae la sección y la vuelve
  a listar; cada pull decide los borrados stale (`settleStaleDeletes`).
- **Pull pronto tras un stale:** `cloudSync.onRemoteConflict` → `scheduleCloudStalePull` (`main.ts`) lanza
  un ciclo con debounce de 3 s y **mínimo 30 s entre dos** (un fichero que vuelve a quedar stale no puede
  encadenar pulls); solo con Cloud activo y el pull inicial OK, y se re-arma si hay subidas propias en vuelo.

### Force

Subida incondicional para la resurrección intencionada (`requeueDirForUpload`; lápida de sección más nueva
que una edición pendiente). Se guarda en el op del journal y el timer lo lee **al dispararse**, así que
sobrevive a re-armados y a fallos; un re-registro normal no lo quita; desaparece al completarse. GitHub
ignora `force`.

### Subidas en serie por fichero

- Cola `uploadQueues` por relPath (otros ficheros no esperan). Cada subida lee la base **justo antes de
  enviar**, bajo `lockedState()`, no al encolar: si el disco ya no tiene el contenido que iba a subir →
  `superseded`, sin enviar; si un pull o el CLI movieron la base, va sobre la nueva o sale stale. Las forzadas
  no miran la base. Tras la espera se comprueba el cambio de cuenta (`assertGeneration`).
- Motivo: dos subidas del mismo fichero a la vez, o una respuesta perdida, dejaban un bloque ⚠️ entre dos
  guardados seguidos del mismo equipo (`tests/electron/cloudOwnUploadEcho.test.ts`).

## Borrados con lápidas (deletes = tombstones)

Decisión: `.agents/decisions/cloud-tombstones.md`.

- Borrar = `PATCH deleted=true, content_ct=''` (se conservan `path_ct` y `key_ct`). Condicionado a la base:
  el remoto solo se borra si la fila es una versión que este disco tuvo (`deletableRow`); si no, gana la
  edición de allí y vuelve (`.agents/context/sync.md` § "La edición gana al borrado").
- **Sin entitlement** la RLS rechaza el PATCH → `DELETE` físico (la fila desaparece sin avisar a los demás;
  asumido: sin suscripción tampoco pueden subir). Solo con la entitlement **verificada** a `false` por un
  fetch de esta ejecución (o verificada a `true` y un 403 por estar obsoleta). Con entitlements desconocidas
  (`!entitlementsKnown`, p. ej. arranque offline) o solo cacheadas (`areEntitlementsFromCache()`) se intenta
  la lápida y, si la RLS la rechaza, se **lanza**: la op sigue en el journal. Invariante de
  `planRemoteDelete`: nunca `'delete'` sin verificar.
- **Borrar una nota entera** (`scheduleDeleteDir` → `deleteRemoteDirNow`): como `path_key` es opaco,
  `listRemotePaths` lista todas las filas vivas, descifra las rutas y filtra por `<dir>/`. El listado va
  **paginado por keyset sobre `seq`** (`collectSeqPages`, el mismo bucle que el pull; espejo en el CLI).
  Trampa: PostgREST corta a 1.000 filas (max-rows de Supabase); sin paginar, las filas de la nota podían
  quedar fuera, el borrado se daba por hecho y la nota resucitaba en los demás dispositivos. Una página que
  falla lanza y el `deleteDir` sigue en el journal: nunca se da por bueno un borrado a medias.
- Cómo aplica el pull una lápida remota: `.agents/context/cloud/pull.md` § "Lápida del ancla".

## Journal y puerta de push

- Reutiliza las transiciones puras de `electron/syncState.ts` con su propio fichero. Las **bases** viven en
  el almacén compartido con el CLI (`.agents/context/sync.md` § "La base y el almacén compartido");
  `cloud-sync-state.json` lleva una copia para una app anterior.
- El upsert se apunta en el journal **al armar** el timer de debounce (5 s), no al dispararse: si no, un pull
  que llegara dentro del debounce no vería la edición como pendiente.
- Lo apuntado con las claves bloqueadas u offline drena tras desbloquear o reconectar: en el ciclo que
  dispara la unión al canal de tiempo real, en un sync manual o, como tarde, en el tick de 5 min.
  `retrySyncJournal` tiene el contrato de GitHub salvo que se salta los ops stale y sube forzados los `force`.
- **Puerta de push** (`initialPullStatus`, como GitHub): nada se sube antes del primer pull OK de cada
  arranque. Con la puerta cerrada (arranque offline, claves managed que no desbloquean offline, e2ee
  bloqueado, cuenta recién cambiada) `schedulePush`/`pushPathsNow` **sí apuntan** el upsert en el journal,
  sin timer (`planLocalPush` → `'ignore' | 'journal' | 'push'`). Motivo: si no, el primer pull no las ve como
  pendientes y las sobrescribe sin copia de conflicto.
- **Catch-up** (`flushPendingLocalChanges`, tras el primer pull): en la primera sincronización (sin
  `lastSync`) sube el corpus entero, metadatos incluidos, condicionado (lo que el servidor tenga y este disco
  no conozca se fusiona, no se pisa). Después encola los ficheros cuya base difiere del disco y, sin base,
  los de las carpetas con `updated` > `lastSync` previo (`filesNeedingCatchUp`); un fichero conservado sobre
  una lápida, solo si ningún diario (de la app o del CLI) tiene ya su subida.
- **Metadatos con la puerta cerrada:** cuentan como pendientes para `planCloudMetadataRow` solo si hay un
  `lastSync` previo. En el primer pull de un dispositivo o cuenta se ignoran (`metadataPendingForPull`) y
  rige la regla del primer reconcile (`.agents/context/cloud/pull.md` § "Metadatos de raíz"). Motivo: un
  `ui-settings.json` o `note-order.json` de la cuenta A apuntado con la puerta cerrada se subiría encima de la
  copia de la cuenta B.
- **403 de RLS (suscripción caducada):** `syncError` accionable; el drain de escrituras se **pausa** mientras
  la entitlement local diga «sin cloud» (sin bucle de reintentos) y se lanza un
  `account.refreshEntitlements()` en segundo plano (`markEntitlementBlocked`); una respuesta fresca sin `cloud`
  **desactiva Cloud** (`.agents/context/monetization/plans.md` § "Al confirmar la pérdida"). Mientras siga activo,
  el drain pausado repone `syncError` = error de suscripción en cada ciclo (el pull lo había limpiado), para
  que la UI y «Sync now» no den por bueno un sync que no puede subir. El pull sigue permitido.
- **«Sin subir»:** `CloudSyncStatus.pendingChanges` = entradas del journal menos las que tienen timer de
  debounce vivo (`countPendingChanges`). Un pull OK limpia `syncError` pero no esto: la titlebar dice «Not
  uploaded» hasta que el journal drena (`.agents/context/sync/provider.md` § "Sync manual y estado del botón de sync").
- **Logs sin títulos:** los logs de consola del motor no llevan relPaths ni dirs (contienen el título de la
  nota); los errores de `fs` se loguean solo por su `code` (`redactError`). Los `syncError` de la UI sí pueden
  llevarlos (no se loguean).

## Orden del ciclo

- `runCloudSyncCycleOnce` (`main.ts`): desbloqueo → si hay mutaciones en vuelo se salta → **pull → broadcast
  del resultado (`notes-updated`) → drain del journal** → broadcast de estado. Motivo: drenar primero dejaba
  que una subida vieja del journal pisara a ciegas; el resultado se emite antes del drain para que un editor
  abierto recargue cuanto antes (si no, podría guardar encima el contenido viejo).
- **Quién lo corre:** cada evento y re-join del tiempo real, el tick de 5 min, el pull tras un stale y el sync
  manual (botón de la titlebar → `sync:pull-active`; «Sync now» del panel → `cloud:pull`; los dos en
  `cloudManualSync`). Todos pasan por el **mismo runner single-flight** (`createCoalescedRunner`,
  `electron/syncCycle.ts`): una petición mientras corre otro ciclo encola uno más (las peticiones se funden)
  y cada llamante espera al ciclo que **empezó después** de su petición, así el manual nunca devuelve el
  resultado de un pull ya en marcha ni solapa dos pulls.
- El ciclo **manual** difiere en tres cosas: con las claves aún bloqueadas tras el auto-unlock pulla igual
  (devuelve «Cloud keys are locked», que es lo que el usuario necesita ver); con mutaciones en vuelo
  **espera** hasta 15 s (`MANUAL_SYNC_SETTLE_TIMEOUT_MS`) en vez de saltarse el ciclo; y su broadcast es el
  manual (recarga completa si no se bajó nada).

## Tiempo real

- `electron/cloudRealtime.ts` abre un WebSocket puro (el global de Node 22, sin `@supabase/supabase-js` ni
  `ws`) contra Supabase Realtime (Phoenix, vsn 1.0.0) con `postgres_changes` sobre `public.files` filtrado
  `user_id=eq.<uid>` (sin `replica identity full`: `user_id` está en la PK). Lógica pura en
  `electron/cloudRealtimeLogic.ts`.
- **El payload nunca se aplica** (es texto cifrado): es solo una señal que `main.ts` debouncea (1,5 s; un push
  ajeno llega como ráfaga) y convierte en un ciclo normal.
- **Cada unión correcta al canal** (la primera y cada re-join) dispara también un ciclo (`isFreshJoin`), para
  recoger lo que cambió con el socket caído sin esperar al tick.
- Heartbeat cada 25 s (ack perdido = reconectar), JWT fresco en cada reconexión + `access_token` cada 45 min
  (expiran ~1 h), backoff exponencial con jitter de 1 s a 60 s, silencioso offline.
- Corre solo con Cloud activo + sesión + claves desbloqueadas: `syncCloudRealtimeState()` reconcilia en cada
  `emitCloudStatusChanged` y `handleAccountStatusChanged`. El tick de 5 min (`CLOUD_AUTO_SYNC_INTERVAL_MS`)
  queda como red de seguridad.
- `realtimeConnected` es informativo: unirse o caerse del canal **no emite evento**; la UI lo relee cada 30 s.

## Dueño de la cuenta

- `settings.cloudSync.userId` es el dueño del estado (journal, `pullSeq`, `lastSync`, `pullRetry`, bases).
  `disableCloudSync()` lo conserva todo para la misma cuenta: reactivar retoma en incremental y los borrados
  pendientes no se pierden.
- `bindCloudSyncToAccount(userId)` (en cada `handleAccountStatusChanged`) y `ensureStateOwner()` (en cada punto
  de entrada que toca el servidor o el journal) comparan con `account.getUserId()`. Si el dueño es **otra**
  cuenta (`shouldResetCloudState`, misma semántica que `cliCloudForUser` del CLI) se tira todo lo suyo: cursores
  y retry set, journal vacío (los ops de A jamás se reproducen en B), bases (`resetBases`), cache de claves de
  nota, timers, avisos de conflicto, `entitlementBlocked`/`syncError`, `initialPullStatus = 'pending'`. El
  siguiente pull es un primer sync.
- **Dueño desconocido** (estado de builds anteriores) → se adopta sin reiniciar (mismo motivo que en el CLI,
  `.agents/context/cloud/cli.md` § "Dueño desconocido"); solo se escribe si hay estado que poseer. Sin sesión →
  no-op. Las claves no se tocan (bloquearlas es otra acción).
- **Cambio de cuenta con trabajo en vuelo:** cada reset incrementa `stateGeneration`. El pull, el drain, los
  timers, `pushPathsNow`, los borrados y cada subida (que captura la DEK al empezar) la capturan al entrar y la
  re-comprueban tras cada `await` y antes de cada petición: un pull de la cuenta anterior no persiste nada
  (`AccountSwitchedError`), el drain se corta y una subida no llega a enviarse.

## Origen del dir de notas

El dueño protege el estado, no las notas en disco: sin más, el primer sync de la cuenta B subiría en el
catch-up las notas que vinieron de A. `syncOrigin.cloud = {userId, email, notesDir}` recuerda con qué cuenta se
reconcilió el dir; con otra cuenta (o un origen `stale`) y notas sincronizables en disco, Cloud no mueve nada
hasta que el usuario elige (fusionar / usar solo las de la cuenta, archivando las locales / apagar Cloud).
Siembra, bloqueo, adopción y resolución: `.agents/context/sync/origin.md` § "Puerta de NoteFlow Cloud".
