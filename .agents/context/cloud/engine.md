# NoteFlow Cloud: motor de sync

## Sync engine (`electron/cloudSync.ts` + lógica pura en `cloudSyncLogic.ts`, tramo 2 — implementado)
- Mismo modelo "archivo por ruta relativa" que el GitHub Sync. **Regla de conflicto:** desde la 0014,
  **fusión en tres vías por fichero** (base / local / remoto) en cuanto el ancla de la carpeta tiene
  base conocida (ver "Fusión en tres vías"); sin base, la regla histórica compartida con GitHub (la
  carpeta de nota es la unidad; decide el `updated:` del `note.md`). `main.ts` enruta por la
  interfaz **`SyncProvider`** (`electron/syncProvider.ts`, ver `sync.md`); **mutuamente
  excluyentes**: si `cloudSync.enabled`, Cloud tiene prioridad y el loop de GitHub se salta
  (enforcement en Settings UI = tramo 4).
- **Notas solo-locales** (`localOnly: true` en `note.md`, hoy solo la de bienvenida): ni se suben, ni
  se journalan, ni se tombstonean, ni entran en la primera subida del corpus — ver `sync.md` "Notas
  solo-locales" (también el cliente CLI desde 2.12.0).
- **Sin cola de mutaciones:** Postgres soporta upserts concurrentes — el invariante de
  serialización del GitHub Sync es un workaround de la Contents API que aquí no aplica. Las filas de
  nota y los json de metadatos de raíz (desde P1) se suben **condicionadas** (RPC
  `cloud_upsert_file_v2`, migración 0014, con fallback a `cloud_upsert_file`, 0011 — ver "Subidas
  condicionadas" y "Fusión en tres vías"); solo las subidas **forzadas** van por el upsert directo
  (`POST /rest/v1/files?on_conflict=user_id,path_key` + `Prefer: resolution=merge-duplicates`).
  **Un** reintento ante error de red/5xx en ambos casos.
- **`updated_at` por fila (decisión):** `note.md` → su propio `updated:` del frontmatter; los
  `.md` de sección → el `updated:` del **ancla de su carpeta** (leído de disco al pushear — así
  todas las filas de una versión de la nota llevan el mismo sello, que es lo que permite a la regla
  de secciones sueltas reconocer "misma versión"); los json de metadatos de raíz → momento de
  escritura. Fallback: momento de escritura. Ojo: los tombstones (`PATCH deleted=true`) ponen
  `updated_at = ahora`.
- **Clave de nota por carpeta:** cache en memoria `dir → noteKey`, sembrada por los pulls y
  poblada bajo demanda (GET del `key_ct` del ancla remota y unwrap; si la nota es nueva, clave
  fresca). Los metadatos de raíz usan clave propia por fila.
- **Deletes = tombstones (decisión):** `PATCH deleted=true, content_ct=''` (el `path_ct`/`key_ct`
  se conservan) para que otros dispositivos se enteren en su pull incremental — **no hay borrado
  por ausencia** (el pull incremental no ve filas "que faltan"). Desde la etapa 1 todo borrado va
  condicionado a la base: el remoto solo se borra si la fila es una versión que este disco tuvo
  (`deletableRow`; si no, la edición de allí gana y vuelve), y una lápida solo borra la carpeta local
  si todos sus ficheros siguen en su base (abajo; detalle en `sync.md` § "La edición gana al
  borrado"). Sin
  entitlement, RLS bloquea el UPDATE → fallback a `DELETE` físico (la fila desaparece sin
  notificar a otros dispositivos — asumido: sin suscripción tampoco pueden pushear). Ese fallback
  solo ocurre con la entitlement **verificada** — obtenida por un fetch en ESTA ejecución — a
  `false` (o verificada a `true` y un 403 por estar obsoleta): con entitlements **desconocidas**
  (`!entitlementsKnown`, p. ej. boot offline) **o solo cacheadas** (`areEntitlementsFromCache()`, la
  cache puede ser vieja) se intenta el tombstone y, si RLS lo rechaza, se **lanza** en vez de borrar
  físicamente — la op sigue en el journal y se reintenta cuando se verifiquen. Decisión pura en
  dos pasos `planRemoteDelete({entitled, verified, patchStatus?})` (`cloudSyncLogic.ts`,
  `'tombstone' | 'delete' | 'defer' | 'done' | 'fail'`), testeada en
  `tests/electron/cloudSync.test.ts` (invariante: nunca `'delete'` sin verificar). Ojo: el
  tombstone lleva `updated_at = ahora` (hora del borrado), no el `updated` de la nota.
  - **Borrar una nota entera** (`scheduleDeleteDir` → `deleteRemoteDirNow`) necesita las filas de
    la carpeta, pero `path_key` es opaco: `listRemotePaths` lista **todas** las filas vivas
    (`select=path_key,path_ct,key_ct,seq&deleted=eq.false`), descifra rutas y filtra por `<dir>/`.
    El listado va **paginado por keyset sobre `seq`** (`collectSeqPages`, puro en
    `cloudSyncLogic.ts`, el mismo bucle que el pull; espejo en el CLI): antes era un único GET y
    PostgREST lo corta a **1.000 filas** (max-rows de Supabase) → si las filas de la nota quedaban
    fuera, no se tombstoneaba nada, el `deleteDir` se daba por completado y la nota **resucitaba**
    en los demás dispositivos (reproducido en vivo). Cualquier página que falle lanza → el
    `deleteDir` sigue en el journal y se reintenta; nunca se borra a medias dando el journal por
    bueno.
  - **Lápida del ancla contra una edición local sin subir:** si llega el tombstone del **ancla**, la
    carpeta local solo se borra si **todos** sus ficheros siguen exactamente en su base
    (`tombstonedDirState` = `at-base`), bajo el lock de la nota y comprobando que nada cambió desde la
    decisión; si algo es solo de aquí (apuntado en el journal o no: el CLI, la app cerrada) o alguna
    sección se escribió allí después de la lápida, la nota vuelve entera (`uploadDirOverTombstones`:
    sube encima de sus lápidas, sobre su `seq`). Con un `upsert` pendiente bajo `<dir>/` (el guard de
    siempre, `planAnchorTombstone` → `keep`) se re-sube forzada. Antes de la etapa 1 la regla era la de
    `updated <= lastSync` más este guard del journal, y sin el guard se perdían
    ediciones (reproducido en vivo): B edita N y su subida falla (queda en el journal); B sube otra
    nota M y `lastSync` pasa por encima del `updated` de N; A borra N; el pull de B ve
    `updated(N) <= lastSync` → `rmSync`, y el reintento del journal **descarta** el upsert porque el
    fichero ya no existe. Lo mismo dentro del debounce de 5 s (el upsert se apunta en el journal al
    **armar** el timer). Además se **resucita la nota a propósito**: `requeueDirForUpload` re-encola
    **todos** los `.md` de la carpeta (debounce + journal, como el catch-up) con subida **forzada**
    (`force` en el op del journal — el tombstone es más nuevo que la edición local por diseño y una
    subida condicionada se rechazaría), no solo el pendiente —
    si solo se re-subiera el fichero pendiente, el resto de secciones seguiría tombstoneado y los
    demás dispositivos recibirían un ancla sin sus secciones (el editor las recrearía vacías). Gana
    la edición local, que es lo que promete `shouldApplyRemoteDeletion` ("newer local edits win").
    El tombstone de una **sección suelta** se salta igual si hay un upsert pendiente de **ese**
    fichero (`hasPendingUpsert`, `syncState.ts`): su `updated_at` es la hora del borrado, así que
    `shouldApplyRemoteSection` lo dejaría pasar siempre; si el tombstone es más nuevo que la versión
    local, ese upsert se marca `force` (si no, la subida condicionada lo rechazaría).
- **Pull incremental por `seq` (0008):** `GET files?select=…,seq&order=seq.asc&seq=gt.<n>&limit=1000`
  con **paginación keyset** (siguiente página desde la última `seq` vista, hasta una página corta) —
  no por offset/`Range`, que se desplaza si se escriben filas a mitad del pull. **Dos marcas
  (decisión):** `pullSeq` = watermark de la máxima `seq` reconciliada y `lastSync` = hora de pared
  del último pull (regla de borrado + UI). Tres modos (`planPullQuery`, puro):
  - `pullSeq` definido → incremental `seq > pullSeq`, **con** tombstones.
  - sin `pullSeq` pero con `pullCursor` (legado, cursor por `updated_at` de versiones anteriores) o
    `lastSync` → **reconciliación completa una vez** desde seq 0 **con** tombstones: recupera lo que
    el cursor viejo se saltó (las reglas de conflicto deciden qué se aplica).
  - sin nada (primer sync) → completa con `deleted=eq.false` (sin `lastSync` no hay nada local que un
    tombstone pueda borrar con seguridad).
  El nuevo watermark es `nextPullSeq(pullSeq, rows)` = máxima `seq` de **todas** las filas de la
  consulta incremental (también las que fallan; esperar por ellas re-bajaría siempre la cola),
  empezando en 0. Tras el primer pull por seq se borra `pullCursor` de los ajustes. Las rutas
  descifradas se sanean (`isSafeCloudRelPath`) antes de tocar disco. Las propias escrituras vuelven
  en el siguiente pull (tienen seq nueva): son no-ops porque el ancla no es más nueva y las secciones
  idénticas no se reescriben.
  - **Retry set de aplicados fallidos (`settings.cloudSync.pullRetry`):** antes el watermark pasaba
    por encima de una carpeta que fallaba al escribirse (antivirus bloqueando un fichero: `note.md`
    escrito con el `updated` nuevo, la sección con el contenido viejo, nunca reintentado — y la
    siguiente edición local re-subía la sección vieja) y `syncError` se limpiaba. Ahora cada fallo se
    apunta en `pullRetry` (path_key → `{relPath?, attempts}`) en el **mismo** `patchSettings` que
    avanza `pullSeq` (atómico): fallo de carpeta → los path_keys de **todas** las filas del grupo +
    las traídas para ella (ancla buscada, secciones listadas); fallo de un json de metadatos → esa
    fila; fila que no descifra → su path_key sin `relPath`. Al empezar cada pull se re-piden por
    `path_key=in.(…)` (trozos de ≤100, `CLOUD_PULL_COLUMNS`) y se mezclan en el lote
    (`mergeRetryRows`: dedupe por path_key, gana la consulta incremental); si esa petición falla, el
    pull aborta sin persistir nada (como `PullAbortError`). El set siguiente se construye solo con
    los fallos de este pull (`nextPullRetry`, puro): lo que se aplicó o ya no existe en el servidor
    sale; las indescifrables se abandonan tras **5** intentos (corrupción permanente no debe dejar el
    error para siempre) y las que fallan al aplicarse tras **50** (`PULL_RETRY_MAX_APPLY_ATTEMPTS`,
    horas de pulls: da tiempo a que se libere un bloqueo transitorio, pero un error local permanente
    — `ENAMETOOLONG`, `EACCES` — no bloquea el espejo a GitHub ni deja el error para siempre); lo
    abandonado se loguea solo como recuento (`countDroppedRetries`); las de ruta insegura nunca entran.
    ⚠️ **Residual del tope de 50:** tras abandonar, una carpeta que quedó **a medio aplicar** (ancla
    nueva escrita, secciones viejas, sus upserts marcados stale) ya no se reintenta ni muestra error:
    solo queda el `console.warn` con el recuento. Una edición local posterior de esa nota re-registra
    los ops (quita el stale) y sube la carpeta **mezclada** (secciones viejas con el `updated` nuevo,
    aceptada por el servidor). Asumido: requiere un fallo de disco persistente durante horas sobre
    esa carpeta concreta. Un pull con errores **deja `syncError`
    puesto**, y `getCloudSyncStatus().error` = `syncError ?? (pullRetry no vacío ? "Some remote
    changes could not be applied on this device; they will be retried.")`, así que un push posterior
    que limpie `syncError` no lo esconde. `initialPullStatus` pasa igualmente a `'ok'` (si no, los
    pushes quedarían bloqueados para siempre). `hasPendingPullRetries()` lo expone: el espejo a
    GitHub (`sync:mirror-to-github`) se niega mientras haya reintentos pendientes (el disco no tiene
    esas filas). El CLI lo replica en `cliCloud.pullRetry`. (El listado de borrados ya pagina, ver
    "Deletes".)
- **Subidas condicionadas (migración `0011_cloud_conditional_upsert.sql`).** Antes el upsert
  (`merge-duplicates`) escribía aunque el servidor tuviera una versión más nueva (o un tombstone) que
  este dispositivo nunca vio: una subida del journal drenada tarde, o el **catch-up del primer sync de
  un segundo dispositivo** (sube su corpus entero), pisaba ediciones o borrados más recientes de otro
  dispositivo — en la prueba en vivo, el corpus inicial de B resucitó 2 s después una nota que A
  acababa de borrar.
  - **Servidor:** RPC `public.cloud_upsert_file(p_path_key, p_path_ct, p_content_ct, p_key_ct,
    p_updated_at, p_anchor_key default null) returns boolean`, `security invoker` (rige la RLS de
    `files`: sin entitlement → 403 igual que antes), `search_path = ''`. Toma primero el **mismo**
    advisory lock por usuario que la 0008 (comprobación + escritura atómicas frente a cualquier otra
    escritura del usuario, sin deadlocks); `newest = max(updated_at)` de las filas del usuario con
    `path_key` = la fila o `p_anchor_key` (**tombstones incluidos**: su `updated_at` es la hora del
    borrado); si `newest > p_updated_at` → `false` sin escribir; si no, upsert con `deleted = false` →
    `true`. **Los empates se aceptan** (re-subir la misma versión es idempotente).
  - **Desde la 0014 es el fallback:** `uploadFileRow` prueba primero `cloud_upsert_file_v2` (condición
    por la `seq` base, ver "Fusión en tres vías"); solo si el servidor no la tiene (404/`PGRST202`) usa
    esta RPC el resto de la sesión. Lo que sigue describe ese camino (y el del CLI, que sigue aquí).
  - **Cliente (`uploadFileRow`):** las filas `<dir>/note.md` y `<dir>/<sec>.md` van por
    `POST /rest/v1/rpc/cloud_upsert_file` (una sección pasa como `p_anchor_key` el HMAC de
    `<dir>/note.md`); `classifyConditionalUpsert` (puro) traduce la respuesta: `true` → subida,
    `false` → **stale**, 404/`PGRST202` → el servidor aún no tiene la 0011 → **fallback** al upsert
    directo (se loguea una vez; sin regresión respecto a antes), 403 → error de suscripción +
    `entitlementBlocked` como siempre. Las subidas forzadas siguen con el upsert directo; los json de
    metadatos de raíz usan la v2 con su base desde P1.
  - **Stale (`SyncJournalOp.stale`, `syncState.ts`):** el servidor ya tiene una versión más nueva de
    la carpeta. No es error (sin `syncError`, 0 ficheros en la actividad, `lastSync` no se mueve): el
    op `upsert` **se queda** en el journal marcado `stale` (`journalMarkStale` — solo marca un op que
    exista, nunca lo recrea), porque sigue siendo una edición local que el servidor no tiene y los
    guards de borrado deben seguir viéndola. `retrySyncJournal` **se salta** los ops stale (re-enviar
    se rechazaría otra vez); los **resuelve el pull** (abajo). Una nueva edición local re-registra el
    op y le quita el `stale`.
  - **Force (`SyncJournalOp.force`):** subida incondicional para la resurrección intencionada
    (`requeueDirForUpload`, tombstone de sección más nuevo que una edición pendiente). Se guarda en
    el op del journal y el timer lo lee **al disparar**, así que sobrevive a re-armados y a fallos
    (el drain lo reintenta forzado); un re-registro normal no lo quita; desaparece al completarse.
    GitHub ignora `force`; `stale` lo usa con su propia regla (subida condicionada de tres vías contra
    su base, también en borrados de sección — ver `sync.md` "Subida condicionada"). Desde P2 un
    **borrado** de sección rechazado (la fila allí no es una versión de este disco) también queda `stale`
    (`remoteEditBeatsDelete`), como en GitHub: retiene el `note.md` que ya no la lista hasta que el pull
    trae la sección y la vuelve a listar, y cada pull decide los borrados `stale` (`settleStaleDeletes`).
  - **El pull resuelve las subidas pendientes:** cuando el pull deja una ruta con el contenido del
    servidor (la escribe, o el disco ya era idéntico) **cancela el timer armado** de esa ruta y
    **completa** su `upsert` pendiente (`settlePathUpload` — arregla también "timer armado con un
    contenido que un pull más nuevo ya había adelantado"). Cuando aplica un ancla remota **entera**
    (remota estrictamente más nueva ⇒ LWW: la carpeta local pierde, pero si tenía una edición
    pendiente distinta se conserva antes como **copia de conflicto**, ver abajo) pide además, en la misma
    petición `fetchRemoteRows`, las secciones listadas que tengan un upsert pendiente (stale o no)
    aunque existan en disco, las escribe y completa+cancela todos los upserts/timers bajo la carpeta
    (`settleDirUploads`). **Antes de la primera escritura** marca `stale` todos los upserts pendientes
    bajo la carpeta y cancela sus timers (`journalMarkDirStale`, persistido): si el aplicado falla a
    medias (ancla nueva escrita, una sección no), un upsert vivo de esa sección se drenaría con el
    contenido perdedor y el `updated` del ancla remota recién escrita — un empate que el servidor
    acepta — y pisaría la sección nueva del servidor; marcados stale, el drain los salta y el
    reintento de la carpeta (retry set) los resuelve.
  - **Ancla tombstone con subidas pendientes** (`planAnchorTombstone`, puro): si **alguna** es no
    stale → guard de siempre (se conserva la nota y se re-sube **forzada**); si **todas** son stale
    **y** el `updated` local no es posterior al borrado (`localUpdatedMs <= updated_at` del
    tombstone, que es la hora del borrado) → el servidor ya dijo que la versión local perdió contra
    una más nueva, que ahora está borrada: se completan los ops y se **borra en local** (LWW, sin la
    regla `updated <= lastSync` — la copia local es una versión que se sabe perdida; resucitarla
    revertiría un borrado con contenido que el servidor rechazó). **Antes del `rmSync`** su contenido
    pendiente se conserva como **copia de conflicto** (nota nueva, ver abajo): la nota original se
    borra igualmente, pero la edición local no desaparece. Si el `updated` local es
    **posterior** al borrado, o desconocido → se conserva y se re-sube forzada como en el caso
    anterior: el journal **no ve todas las ediciones** — las hechas con Cloud desactivado o desde
    el CLI no se apuntan nunca (las hechas con la **puerta de push cerrada** — antes del primer pull
    de cada arranque, claves bloqueadas — **sí** se apuntan desde la corrección de las copias de
    conflicto, ver "Gate de push"), y sin esta comprobación un borrado más antiguo las eliminaría (D con op
    stale, edición en T5 con las claves bloqueadas, otro dispositivo borra en T4 < T5 → al
    desbloquear se perdería T5). Sin pendientes → la regla de las bases: se borra solo si toda la carpeta
    sigue en su base; si no, vuelve entera (ver "Deletes").
  - **Copias de conflicto (QA "B2").** (Lo que sigue es el camino de las carpetas **sin base de ancla**
    — ramas wholesale / por secciones —, el tombstone `'lost'` y el ancla cifrada/ilegible. Con base, el
    pull decide por fichero y una sección que cambiaron los dos **se fusiona por ítems dentro de la
    nota** (sin copia, ver "Fusión de una sección que cambiaron los dos lados"); la copia de solo esas secciones queda
    como red de seguridad (nota cifrada, fusión fallida) y reutiliza `writeConflictCopy`, el aviso y el
    dedupe por `conflictCopied`.) Sin ellas, una edición hecha **sin conexión** se perdía en
    silencio en todas partes: A edita X offline (el upsert queda en el journal), B edita X y llega
    al servidor; al reconectar, el pull de A ve el ancla remota estrictamente más nueva → rama
    wholesale → sobrescribe la carpeta y `journalMarkDirStale` + `settleDirUploads` tiran los
    upserts de A (igual el tombstone `'lost'` hacía `rmSync`). Ahora, **antes de sobrescribir**
    (rama wholesale, solo si la carpeta local existe — después de traer `toFetch` y antes del
    marcado stale; y en la rama **por secciones** — ancla no aplicada —, antes de escribir una
    sección remota que pasa `shouldApplyRemoteSection` sobre un fichero con upsert pendiente: ahí
    `planConflictCopy` se evalúa **solo** sobre los ficheros que se van a sobrescribir, con el mapa
    del servidor limitado a esas filas, para que un `note.md` pendiente que no se toca no cuente
    como "difiere"; contenido idéntico = el eco de la propia subida → sin copia; si hay copia se
    marca la carpeta entera, así que cuando llegue el ancla la rama wholesale no hace otra)
    **o de borrar** (tombstone `'lost'`, antes del `rmSync`), `preserveConflictCopy`
    (`cloudSync.ts`) mira los upserts pendientes bajo `<dir>/` (stale o no) **sin** el flag
    `conflictCopied` (`conflictCopyCandidates`, `syncState.ts`) y decide con `planConflictCopy`
    (puro, `cloudSyncLogic.ts`): hace falta copia si alguna ruta pendiente existe en local y
    difiere de lo que dejará el servidor (ancla remota + filas del grupo + secciones traídas;
    tombstone/ausente = null; en el tombstone todo es null). El `note.md` se compara **sin la
    línea `updated:`** (siempre difiere); las secciones byte a byte. Notas **cifradas**: solo hay
    ancla y re-cifrar cambia iv/ciphertext, así que casi siempre se copia aunque el texto sea el
    mismo — asumido y seguro (main no puede descifrar). La copia (`buildConflictCopy`, puro) es la
    **carpeta local entera** con `id` nuevo (8 chars, `newNoteId`), `title` = `"<título>
    (conflict copy YYYY-MM-DD HH:mm)"` (hora local; sufijo localizado en `electron/i18n.ts`
    `sync.conflictCopy`, inyectado desde `main.ts` con `setConflictCopyLabel`) y `updated` = ahora;
    todo lo demás del frontmatter se conserva (grupo, carpeta, tags, `sections[].file`, bloque
    `encryption` — la copia de una nota cifrada sigue cifrada con la misma contraseña) y las
    secciones se copian con el mismo nombre. Dir = `<slug>-<id>` con la regla de `noteDirname`
    (espejo en `noteFormat.ts` de `src/lib/noteUtils.ts` y del CLI). Se escribe (`mkdirSync` no
    recursivo; si falla a medias se borra lo creado y **se lanza** → catch por carpeta → retry set:
    la carpeta original **no** se toca en ese pull), se marcan los ops con `conflictCopied`
    (`journalMarkDirConflictCopied`, persistido) y se sube por el camino normal
    (`schedulePushUnguarded`: condicionada, journaled, clave de nota fresca — unguarded porque el
    primer pull del arranque corre con la puerta de push cerrada). Su dir va a `updatedFiles`
    (renderer + índice de IA) y cuenta en `pulled`/`filesDown`; después el pull sigue exactamente
    como antes. **Dedupe:** si el aplicado falla a medias, el reintento vuelve a la rama wholesale
    con los mismos ops pendientes, pero ya marcados `conflictCopied` → sin segunda copia; un
    re-registro (`journalRecord`, nueva edición local) quita el flag. El GitHub Sync usa el mismo
    flag para el dedupe de sus propias copias. La escritura de la copia en disco
    (`writeConflictCopy`) y el tipo del aviso viven en `electron/conflictCopy.ts`, compartidos con
    GitHub; `preserveConflictCopy` (decisión + journal + subida + aviso) sigue en `cloudSync.ts`.
    **Aviso en la UI:** `CloudSyncStatus.conflictCopies` (`{count, titles, at}`, solo en memoria
    de la sesión, acumulado entre pulls hasta descartarlo) → `ActiveSyncStatus.conflictCopies` (de
    nivel superior: es el aviso del backend activo, el mismo campo para GitHub)
    → punto ámbar en el botón de sync del titlebar + bloque en su tarjeta con los títulos y botón
    *Dismiss* (IPC `sync:dismiss-conflict-copies`, que limpia el aviso de los dos backends; antes
    `cloud:dismiss-conflict-copies`); se limpia también al cambiar de cuenta
    (`resetCloudSyncState`) y al desactivar Cloud. Logs: solo recuentos.
    **Requisito: la edición tiene que estar en el journal.** Antes, con la puerta de push cerrada
    (`initialPullStatus !== 'ok'`: arranque offline, claves managed que no desbloquean offline,
    claves e2ee bloqueadas, cuenta recién cambiada) `schedulePush` volvía **sin apuntar nada** → el
    primer pull sobrescribía esas ediciones sin copia (B2 otra vez). Ahora `planLocalPush` (puro)
    decide `'ignore'` (Cloud desactivado/no configurado — sin cambios) · `'journal'` (puerta
    cerrada: `journalRecord` del upsert **sin timer**, tras `ensureStateOwner`) · `'push'`;
    `pushPathsNow` (imports, tools del chat) hace lo mismo. No se sube nada antes del primer pull
    OK: `retrySyncJournal` ya retorna si `initialPullStatus !== 'ok'`; tras el pull,
    `flushPendingLocalChanges` + el drain los suben. Descartada a propósito la heurística "`updated`
    local > `lastSync` ⇒ candidata": daría copias espurias cuando otro dispositivo edita encima de
    una edición propia ya subida. **CLI** (`cloudPullNow`):
    mismo espejo en la rama wholesale (carpetas sin base de ancla; con base, la rama de tres vías del
    CLI) con `pendingUpserts` (mismas reglas y helpers; idioma según
    `settings.language`), sube la copia con `cloudPushFile` (lo que no llega queda en
    `pendingUpserts` para `noteflow push`) e imprime `Conflict: local changes kept as "…"` (en la rama
    de tres vías, una sección fusionada con marcas imprime en su lugar `Merged with conflicts: "…" —
    both versions kept, look for the ⚠️ markers`); su
    tombstone siempre conserva con subidas pendientes, así que no necesita copia. Dedupe del CLI: al
    crear la copia la carpeta pasa a `reconciledDirs` (sus pendientes salen de `pendingUpserts` en la
    escritura final aunque el aplicado falle); **residual:** un CLI matado antes de esa escritura
    copia otra vez en la siguiente ejecución. Tests: `tests/electron/cloudConflictCopy.test.ts`,
    `tests/electron/syncState.test.ts`, `tests/cli/conflictCopy.test.ts`.
    **Residuales (asumidos / fuera de alcance):**
    - Las ediciones hechas con **Cloud desactivado**, o por el **CLI con la app cerrada**, no las
      apunta el journal de la app → no son candidatas.
    - `noteflow cloud pull` ejecutado mientras la app tiene una edición offline en **su** journal
      (mismo dir de notas): el CLI solo conoce sus propios `pendingUpserts`, pero las bases son las
      mismas (el almacén compartido), así que el fichero que difiere de su base es un cambio local: se
      conserva y se sube, o se fusiona si el remoto también cambió. Sin base (carpeta nunca
      sincronizada), la regla LWW de antes la puede sobrescribir sin copia.
    - La comparación del ancla es **textual** (sin `updated:`): otro cliente que formatee el YAML de
      otra manera produce una copia espuria (segura).
    - La copia conserva `favorited`/`expiresAt` y el contenido con alarmas → las alarmas pueden
      sonar dos veces (original + copia).
    - El **GitHub Sync** tiene su propia regla (subida condicionada de tres vías + camino de conflicto
      del pull, que fusiona igual y usa las mismas copias y el mismo aviso): residuales en `sync.md`
      "Subida condicionada".
    - ~~El caso simétrico (edición local pendiente más nueva que una versión remota nunca vista → LWW
      sin copia)~~ — **resuelto con la fusión en tres vías** (reproducido en producción el 2026-11-03:
      portátil offline editó una sección, el PC había editado otras dos el finde, y el catch-up subió la
      carpeta entera pisándolas). Solo persiste para carpetas **sin base de ancla** (transición, ver los
      residuales de "Fusión en tres vías").
    - Sin `note.md` local no se copia (no es una nota legible).
  - **Orden del ciclo (`runCloudSyncCycleOnce`, `main.ts`):** desbloqueo → si hay mutaciones en vuelo
    se salta el ciclo → **pull → broadcast del resultado (`notes-updated`) → drain del journal** →
    broadcast de estado (antes drenaba primero: una subida vieja del journal pisaba a ciegas). El
    resultado del pull se emite **antes** del drain para que un editor abierto recargue la versión
    traída cuanto antes (el drain puede tardar, y mientras el editor podría guardar encima el
    contenido viejo). Los guards del journal del pull (`shouldPullSkipDir`/`File`,
    guard de borrado) mantienen a salvo lo pendiente.
    **Quién lo corre:** Realtime (cada evento y cada re-join), el tick de 5 min, el pull de
    resolución de stale **y el sync manual** (botón de la titlebar → `sync:pull-active`, "Sync now"
    del panel → `cloud:pull`; los dos en `cloudManualSync`) — todos por el **mismo runner
    single-flight** (`createCoalescedRunner`, `electron/syncCycle.ts`, puro y testeado): un ciclo
    pedido mientras corre otro encola **uno** más (las peticiones se funden) y cada llamante espera al
    ciclo que **empezó después** de su petición, así el manual nunca devuelve el resultado de un pull
    ya en marcha ni solapa dos pulls. Antes el manual solo hacía `pullNotes` (sin drain, y en paralelo
    al ciclo): lo pendiente de subir esperaba al tick y la UI decía "Synced" porque el pull OK limpia
    `syncError` (QA 2026-11-11). El ciclo **manual** difiere en tres cosas: con las claves aún
    bloqueadas tras el auto-unlock **pulla igualmente** (el pull devuelve "Cloud keys are locked", que
    es lo que el usuario que pulsó necesita ver; el drain es no-op); con mutaciones en vuelo **espera**
    a que aterricen (`waitUntil`, hasta 15 s, `MANUAL_SYNC_SETTLE_TIMEOUT_MS`) en vez de saltarse el
    ciclo (si no aterrizan, devuelve un resultado vacío y el estado las muestra como pendientes); y su
    broadcast de notas es el manual (recarga completa si no se bajó nada — `broadcastPulledNotes`).
    Los guards de entitlement (`entitlementBlocked`) y de pull inicial siguen dentro de
    `retrySyncJournal`.
    **Estado "sin subir":** `CloudSyncStatus.pendingChanges` = entradas del journal (menos las que
    tienen timer de debounce vivo; `countPendingChanges` en `syncState.ts`). Un pull OK limpia
    `syncError` pero no esto, así que la titlebar muestra **"Not uploaded"** y el panel "N local changes
    not uploaded yet" hasta que el journal drena (ver `.agents/context/sync/provider.md` § botón de sync).
  - **Metadatos de raíz (desde P1, con base y a tres vías):** cada JSON de raíz tiene base en el almacén
    compartido (`seq` + hash + su texto), sube condicionado a ella (sin base, `p_base_seq = 0`) y su fila se
    decide con `planCloudMetadataRow` (`electron/githubMetadata.ts`, espejo en el CLI; la misma regla que
    GitHub): fila no más nueva que la base → nada; igual al disco o versión propia → base; con base y
    editado aquí → `mergeMetadata` a tres vías con el texto de la base; base sin texto y fichero distinto:
    con subida pendiente, unión ganando lo local (y la versión remota guardada aparte); con el almacén leído
    del `.bak`, aplazar (retry set, hasta 3 pulls); si no, la regla sin base. **Sin base**: la regla del
    primer reconcile (copia en `userData/cloud-metadata-backups/<ISO>/` y unión por `id` prefiriendo lo
    remoto), salvo con una subida pendiente (una edición de antes de tener bases): unión ganando lo local.
    Antes eran un upsert directo y «gana el remoto» (`lost-group` del fuzz: un grupo creado por el CLI
    desaparecía). Detalle en `sync.md` § "Metadatos de raíz con base".
  - **Casos residuales (asumidos):** un op stale cuya versión más nueva en el servidor es un tombstone
    que el pull ya no aplicará (llegó en un pull anterior, o el primer sync no trae tombstones) se
    queda en el journal: la nota sigue solo en local y una nueva edición la re-sube (con `updated`
    más nuevo → aceptada, resucita). Pasa sobre todo con el corpus de un segundo dispositivo que aún
    tenía notas borradas en otro sitio: ya **no** las resucita en remoto, pero tampoco las borra en
    local. El CLI no aplica `force` al tombstone de una **sección** con subida pendiente (se salta y
    `noteflow push` la re-sube condicionada, puede quedar stale) — solo a la re-subida de una carpeta
    conservada (`cliCloud.forceUpserts`).
- **Fusión en tres vías por fichero (bases + migración `0014_cloud_base_seq_upsert.sql`).** El bug
  (reproducido en producción el 2026-11-03, se perdieron ediciones): la resolución era LWW por carpeta
  comparando solo el `updated:` del `note.md`, sin noción de "versión sobre la que se hizo la edición
  local". Portátil sincronizado el viernes; el finde el PC edita dos secciones; el lunes el portátil
  arranca **sin conexión** y edita otra sección (`updated` = lunes, upsert en el journal). Al volver la
  red el pull veía el ancla remota (domingo) no más nueva → no aplicaba nada (ni las secciones:
  `shouldApplyRemoteSection` = remota ≥ local, falso); el catch-up re-encolaba **todos** los `.md` de
  la carpeta y la subida condicionada de la 0011 los aceptaba por más nuevos → las secciones del PC
  quedaban pisadas en Cloud y el PC se bajaba la versión vieja, sin copia. Diseño (lógica pura en
  `cloudSyncLogic.ts`, testeada en `tests/electron/cloudThreeWay.test.ts`, incluido un **escenario
  simulado** contra un servidor en memoria con la semántica de la 0014):
  - **Base por fichero** (`SyncState.bases[relPath] = {seq, hash}`: la vista de la app del **almacén de
    bases compartido** con el CLI, `<dir de ajustes del CLI>/sync-bases/<clave>/state.json` — `sync.md` §
    "Modelo del sync" —; `cloud-sync-state.json` lleva una copia para una app anterior; un cambio de cuenta
    vacía el almacén, `resetCloudSyncState` → `resetBases`): la **`seq` del servidor** de la versión de
    la que desciende el fichero del disco + `hashForBase` (sha-256; el `note.md` **sin la línea
    `updated:`** ni los sellos `updated` por sección — ver `note-format.md` "`updated` por sección" —,
    las secciones byte a byte). Se actualiza cuando el pull **escribe** una fila remota o
    comprueba que el disco **ya es idéntico** (`recordPulledBase`, también en las ramas históricas
    wholesale/por secciones y con el ancla idéntica — así se van creando las bases), cuando una subida es
    **aceptada** por la v2 (seq devuelta + hash de lo subido; `recordUploadedBase`), y se **borra** al
    aplicar un tombstone, al borrar la carpeta (`dropCloudBasesUnder`: tombstone del ancla aplicado o de
    una carpeta que ya no existe en local, `deleteDir` completado) o tras una subida que no devuelve seq
    (0011 de fallback, upsert directo/forzado — el siguiente pull la re-establece con el eco). Hash `''`
    (`TOMBSTONE_BASE_HASH`) = tombstone remoto sobre el que se conserva una edición local. La base solo se
    mueve cuando el disco ya tiene esa versión, fichero a fichero y bajo el lock de la nota (I1–I3).
  - **Servidor (0014):** `public.cloud_upsert_file_v2(p_path_key, p_path_ct, p_content_ct, p_key_ct,
    p_updated_at, p_base_seq bigint default null, p_anchor_key default null) returns bigint`, `security
    invoker` (RLS de `files`: sin entitlement → 403), `search_path = ''`, el **mismo** advisory lock por
    usuario que 0008/0011, `EXECUTE` revocado a public/anon y concedido a authenticated. Con
    `p_base_seq` → escribe solo si la fila actual de `p_path_key` (**tombstone incluido**) no existe o
    su `seq = p_base_seq`; con `null` → la regla de la 0011 (`updated_at` de la fila y del ancla). Devuelve
    la `seq` asignada por el trigger (`returning seq`) o **`null` si es stale**. Aditiva: la 0011 no se
    toca. **Aplicada al proyecto real el 2026-11-03.**
  - **Cliente — subida (`uploadFileRow`):** filas de nota y JSON de raíz no forzados → v2 con
    `p_base_seq` = la base de lo que el disco tiene al enviar (sin base: `0` para un JSON de raíz o un
    `agent.md` — «que no haya ninguno» —, `null` para el resto) (`classifyBaseUpsert`: número → subida + nueva base; `null` → `stale`,
    como siempre: op `stale` en el journal, lo resuelve el pull; 403/error igual que antes; 404/`PGRST202`
    → fallback a la 0011 **el resto de la sesión**, aviso una vez). Forzadas: upsert directo.
  - **Cliente — catch-up (`flushPendingLocalChanges` → `filesNeedingCatchUp`):** un fichero con base
    se encola **solo si su hash difiere de la base** (ignorando la puerta por `updated` de la carpeta);
    sin base, la puerta histórica (`updated` > `lastSync` previo, o primer sync).
  - **Cliente — pull (`reconcileDirThreeWay` → `planThreeWayDir`, puro):** rama nueva por carpeta, que
    **sustituye** a las ramas wholesale y por secciones cuando la carpeta existe en local y su
    `<dir>/note.md` tiene base. Va **después** del tombstone del ancla (sigue con la lógica histórica:
    guard del journal, `planAnchorTombstone`, copia/resurrección) y del caso "carpeta local
    inexistente" (nota nueva → rama wholesale histórica, que ya registra las bases). Pasos:
    1. **Antes de escribir nada** pide (`fetchRemoteRows`, una petición; fallo → `PullAbortError`) las
       secciones que lista el ancla remota del lote que no vienen en él y faltan en disco (o están
       pendientes aquí sin base); sus filas van a `fetchedForDir` (retry set) como en la wholesale.
    2. **Síncrono desde aquí** (ninguna subida, timer ni guardado se intercala): lee la carpeta local
       entera y planifica. Por cada fila remota de sección (`planFileReconcile`): sin base → la regla
       histórica por sección (`planLegacySection`: decide el `updated` del ancla, pendiente → copia),
       **salvo** si el fichero no existe aquí (y no hay borrado pendiente) → **apply** siempre: no hay
       nada local que perder (típicamente una sección añadida en el otro dispositivo; saltarla por
       `updated` dejaba el ancla listándola sin fichero → el editor la recreaba vacía y la subía en blanco);
       eco de una **versión propia** (`inFlightHashes`, que el motor rellena con `ownEchoHashes` — las
       subidas en la red y el registro `sent` del almacén —: ver "Versiones propias en el pull" abajo) → se
       adopta como base, nunca conflicto con un guardado local posterior;
       `seq < base.seq` → **outdated** (una subida propia ya fue más allá mientras corría el pull: se
       ignora); `seq = base.seq` → **keep** (el remoto no cambió; si lo local cambió se sube con esa base
       — se re-encola si su op es `stale`, que el drain se salta, o si no tiene op); `localChanged` =
       hash local ≠ base **o** upsert pendiente; sin cambio local → **apply** (escribir/borrar, base,
       `settlePathUpload`); mismo contenido → **adopt** (base + settle); tombstone sobre cambio local →
       **keep-local** (base = seq del tombstone con hash `''`, también sin base previa, re-subida; solo si
       lo de aquí difiere de su base — una subida apuntada de un fichero idéntico a su base no resucita la
       sección —, y la sección queda marcada `revived` en el almacén: `sync.md` §
       "La edición gana al borrado"); distinto → **conflicto** → **fusión por ítems** (`mergeSectionText`, ver "Fusión de una
       sección que cambiaron los dos lados" abajo; también para el conflicto de la regla histórica sin base de
       sección, `planLegacySection`; un `agent.md` sin base nunca se decide por fechas: se fusiona
       por bloques): se escribe el resultado, la base pasa a `{seq remota, hash(remota)}` (y se
       guarda su contenido), la sección va a `upload` (re-subida sobre la seq remota; quita `stale`) y a
       las conservadas (sigue listada; el ancla lleva el `updated` local si es posterior); si tiene
       bloques de conflicto va a `plan.conflictMarkerSections`. Si el resultado es idéntico a la remota
       → como *apply* (settle). **Red de seguridad:** nota cifrada (`encryption:` en el ancla local o
       remota) o fusión que lanza / devuelve algo inesperado → como antes: la remota a la nota y la
       local a una **copia de conflicto con solo esas secciones** (`plan.copySections`,
       `buildConflictCopy`/`writeConflictCopy` con `onlySections`; dedupe por `conflictCopied` de esos
       ops, `journalMarkConflictCopied`). Las secciones con `delete` pendiente no se tocan.
    3. **Ancla** (si viene en el lote, `mergeAnchors` → `mergeAnchorTexts` de `electron/anchorMerge.ts`,
       con el texto de la base del almacén): **campo a campo** desde la etapa 4 — cada campo, del lado que lo
       cambió; un choque real, del lado con `updated` mayor; secciones por fichero, etiquetas como conjunto,
       claves desconocidas a tres vías (detalle en `sync.md` § "`note.md`, por campos"). Sin texto de base y
       cambiados los dos: el remoto más lo que solo tiene lo local (secciones en disco, etiquetas, favorito,
       `aiHidden`). Una sección viva que el ancla remota deja de listar con prueba de que una edición ganó
       sigue listada (`keepAliveSections`). **En todas las ramas** se vuelven a listar las secciones cuyo
       cambio local se conserva en disco (keep / keep-local / pendientes) y las que se reescriben desde el
       remoto sobre un fichero que faltaba aquí — si no, la edición quedaría en un fichero huérfano que no
       lista nadie (sección borrada en el otro dispositivo y editada aquí, o al revés). Si la
       carpeta **conserva cambios locales** (secciones keep/keep-local o pendientes fuera del lote) y el
       `updated` local es posterior, el resultado lleva el `updated` local (el ancla del servidor debe
       decir cuándo cambió la nota por última vez). Ancla **cifrada** o ilegible en conflicto → no se
       fusiona: la remota gana la carpeta entera y la **carpeta local entera** va a la copia (como antes;
       todas las filas remotas se aplican y se completan todos los upserts pendientes de la carpeta).
       Base del ancla = seq remota.
    4. Ejecución: copia primero (lee el disco; si falla lanza → retry set, nada escrito); los upserts
       que se van a completar se marcan `stale` + se cancelan sus timers (persistido — si el aplicado
       falla a medias el drain no los sube); borrados, escrituras (**secciones primero, `note.md` el
       último**), bases, settles y **re-subida** (`schedulePushUnguarded`, que quita `stale`) de todo lo
       que acaba distinto del servidor — el ancla fusionada se sube con base = seq remota.
    El escenario del bug queda: secciones del PC aplicadas (el portátil no las tocó), la del portátil
    conservada, ancla con el `updated` del portátil re-subida con base = seq del PC, sin copia; el
    catch-up solo sube la sección del portátil. Si ambos tocaron la misma sección → fusión por ítems en
    la nota (marcas ⚠️ solo si escribieron distinto el mismo texto), sin copia. Además (P2), el paso 3b
    deja cada bloque de `agent.md` con el estado de la línea de su tarea (`agentDocWithLineStates`).
  - **Fusión de una sección que cambiaron los dos lados.** Desde la etapa 2 es **por ítems**
    (`mergeSectionText` de `electron/sectionMerge.ts`, la misma en la app, el renderer y el CLI —
    generada —; descripción, garantías, tablas, dibujos, líneas de tarea y marcas en `sync.md` § "Modelo del
    sync" → "La fusión de una sección, por ítems"). Lo propio de Cloud:
    - **Origen** (2026-11-06): el CLI añadió una línea al final de una sección cuya versión remota la app ya
      había bajado al mismo disco; la base del CLI seguía en la anterior → `stale` → el pull veía «cambiaron
      los dos» y creaba una copia idéntica salvo la línea. Hoy las dos líneas se quedan, sin marcas.
    - **Bloque de conflicto** (decisión del usuario: las dos versiones en la misma nota, nunca nota aparte),
      solo para el mismo texto escrito distinto en los dos lados: `> ⚠️ Sync conflict (2026-11-06 09:38) —
      version from DESKTOP-ABC:` · versión del equipo que fusiona · `> ⚠️ Sync conflict — version already
      synced:` · versión remota · `> ⚠️ End of sync conflict` (ES: `Conflicto de sincronización (…) — versión
      de DESKTOP-ABC:` / `… — versión ya sincronizada:` / `Fin del conflicto de sincronización`), separadas
      por líneas en blanco. **Nunca "este dispositivo"**: el texto se sincroniza; la marca nombra al equipo
      que fusionó (`os.hostname()`; en el CLI `os.hostname() + " (CLI)"`) y la hora local. Plantillas con
      `{time}`/`{device}`: `electron/i18n.ts` `sync.conflictMarkers`, resueltas con `sectionConflictLabels`
      (puro, `cloudSyncLogic.ts`) en el inyector de `main.ts` (`cloudSync`/`githubSync.setConflictMarkerLabels`);
      CLI: `SECTION_CONFLICT_LABEL_TEMPLATES` según `settings.language`. Sin etiquetas inyectadas (tests) →
      `DEFAULT_SECTION_CONFLICT_LABELS`.
    - **Texto de la base:** el del almacén de bases compartido (`userData/cloud-base-content/<hash>` de la
      app y `<dir de ajustes del CLI>/cli-cloud-base-content/<hash>` del CLI; cada uno escribe en el suyo y lee
      los dos). Se guarda con cada base registrada (secciones, `note.md` sin sellos y JSON de raíz) y se poda
      al final de un pull correcto (nunca lo de menos de 10 min ni sin bases conocidas). El planificador
      **verifica** el hash de lo que le dan; un texto que falta, corrupto, una base `''` (tombstone) o
      `UNKNOWN_BASE_HASH` (bootstrap) → dos vías (no se pierde nada; sin base no se distingue un borrado de
      una adición, así que una línea borrada en un lado puede volver). Un cambio de cuenta los vacía.
    - **Aviso:** `CloudSyncStatus.conflictMerges` / `ActiveSyncStatus.conflictMerges` (`{count, titles,
      at}`, mismo tipo y vida que `conflictCopies`) → mismo bloque ámbar y punto del botón de sync. Una
      fusión limpia no avisa. CLI: `Merged with conflicts: "<título>" — both versions kept, look for the
      ⚠️ markers`.
    - **Red de seguridad:** nota cifrada (`encryption:` en el ancla local o remota) o una fusión que lanza →
      la remota a la nota y la local a una **copia de conflicto con solo esas secciones**
      (`plan.copySections`, `writeConflictCopy` con `onlySections`; dedupe por `conflictCopied`). Ancla en
      conflicto cifrada o ilegible (`whole`) → copia de la carpeta entera.
  - **Bootstrap de bases (una sola vez, al actualizar):** sin él, un portátil recién actualizado que
    edita offline una nota antes de que tenga base repetiría el bug tal cual. `needsBasesBootstrap`
    (puro): dispositivo con estado previo (`pullSeq`, `pullCursor` heredado o `lastSync`) y sin
    `settings.cloudSync.basesBootstrapped` → ese pull es una **reconciliación completa desde seq 0 con
    tombstones** (`planPullQuery(s, {bootstrapBases: true})`, el mismo modo que el `pullCursor`
    heredado) y **toda** carpeta local va por la rama de tres vías con bases sintetizadas
    (`synthesizeBootstrapBases`, puro) para los ficheros sin base real:
    - fila **ya vista** (`seq` ≤ el watermark previo y fuera del retry set): es lo que este dispositivo
      reconcilió → **base real** `{seq, hash(fila)}`, persistida. Local idéntico → nada; local distinto
      → cambio local, se conserva y se sube sobre esa seq. Un tombstone ya visto no recibe base (regla
      histórica);
    - fila **no vista** (cambio remoto desde el último pull de este dispositivo; la versión que
      sustituyó ya no existe en el servidor) → base **supuesta**, solo para el plan, con `seq` justo por
      debajo de la de la fila: si el fichero tiene **upsert pendiente** (edición offline antes del primer
      pull de esta versión), o la carpeta tiene **ediciones no apuntadas** (`note.md` sin op pero con
      `updated` > `lastSync`: Cloud desactivado, CLI) → contenido desconocido (`UNKNOWN_BASE_HASH`) →
      idéntico = adopt, distinto = **conflicto** (fusión de dos vías de la sección en la nota — sin
      contenido de base —: lo que solo tiene un lado se queda sin marcas, y solo el mismo ítem escrito
      distinto en los dos lados va entre marcas; el `note.md` se fusiona) —
      **nunca se pisa en silencio**; si no, el fichero local se toma como no
      cambiado desde el último sync (su propio hash; `''` si falta) → se aplica el cambio remoto.
    `basesBootstrapped = true` se escribe en el **mismo** `patchSettings` que avanza `pullSeq` (en todo
    pull correcto: también un primer sync o un dispositivo que ya tiene bases, que no lo necesitan); un
    cambio de cuenta lo borra con el resto. **No** se condiciona a "`bases` vacío" (lo que se pidió): un
    bootstrap abortado (`PullAbortError`, caída) ya habría dejado bases parciales persistidas y no se
    reintentaría nunca; las bases reales existentes tienen prioridad sobre las sintetizadas.
    **Desviación deliberada de "difiere + pendiente → copia":** se aplica solo a las filas **no
    vistas**. Para una fila ya vista (el remoto no cambió desde el último pull) la edición offline se
    conserva y se sube sin copia: copiar ahí sacaría la edición a una copia y revertiría la nota en el
    caso más común (editar offline sin que nadie más toque la nota). Coste: baja el corpus entero una vez
    y lee cada carpeta local; los metadatos de raíz siguen la regla de siempre (como en la reconciliación
    del cursor heredado). **Carpetas que fallan en la siembra** (error de disco → retry set): no pierden
    la protección. Sus bases supuestas nunca se guardaron, así que el reintento (sin contexto) volvería a
    la regla LWW — el bug original. Se persisten en `settings.cloudSync.basesBootstrapPending`
    (`{seenSeq, lastSyncMs, retryKeys, dirs}`: el contexto de la siembra + las carpetas fallidas,
    `nextBootstrapPending`/`parseBootstrapPending`, puros) en el mismo patch que avanza `pullSeq`; cada
    pull aplica ese contexto a esas carpetas cuando vuelven en el lote y las quita al reconciliarlas sin
    error. Elegido frente a "no poner el flag mientras falle alguna": un error de disco permanente
    haría una reconciliación completa en cada pull para siempre. Un cambio de cuenta lo borra. Tests:
    `synthesizeBootstrapBases`, `needsBasesBootstrap`, `nextBootstrapPending` y escenarios
    "laptop just updated" en `tests/electron/cloudThreeWay.test.ts`.
  - **Pull pronto tras un stale:** cuando una subida condicionada vuelve `stale` (v2 o 0011),
    `cloudSync.onRemoteConflict` avisa a `main.ts` (`scheduleCloudStalePull`), que lanza un ciclo de
    Cloud (`runCloudSyncCycle`) a los `staleResolvePullDelay` ms: debounce de 3 s (un solo timer armado a
    la vez) y **mínimo 30 s entre dos** de estos pulls (un fichero que vuelve a quedar stale no puede
    encadenar pulls); solo con Cloud activo y el pull inicial OK, y se re-arma si hay subidas propias en
    vuelo (el ciclo se apartaría). Mismo papel que `githubSync.onRemoteConflict`.
  - **Residuales (asumidos):**
    - **Transición residual:** tras el bootstrap toda carpeta sincronizada tiene base. Las ediciones
      no apuntadas en el journal sobre ficheros cuya fila ya se había visto se suben sin más (no hay
      forma de saber si el remoto también cambió antes: no cambió, porque la fila es la vista).
    - El **CLI** usa **las mismas bases** que la app (el almacén compartido, `sync.md` § "Modelo del
      sync"): una subida de uno es, para el otro, una base que ya tiene el disco, no un cambio remoto. Antes
      cada uno tenía las suyas y se parcheaba con la «base adoptada de la app» (`adoptAppCloudBases`,
      `floors`, `holdAppSyncedUploads`, `readDesktopCloudState`), retirada en la etapa 7.
    - Los **borrados locales** van condicionados a la base (etapa 1): una sección o nota que otro
      dispositivo editó después no se borra; la edición vuelve y queda listada (`sync.md` § "La edición gana al
      borrado").
    - Una versión propia se reconoce por **hash + `updated_at`**: si la fila cambia de `updated_at` entre
      la subida confirmada sin respuesta y el pull, o el `updated` del ancla no se pudo leer al enviar, no
      hay eco y se fusiona como con cualquier otro dispositivo (posible bloque de más; nunca pérdida). Una
      versión cuyo registro en `sent` no llegó a guardarse (el proceso murió entre enviar y apuntar, un
      cliente anterior) tampoco.
    - Cuando el pull adopta una fila propia con **otra** versión del fichero en la red, esa se rechaza y
      el texto local se re-sube con un timer (una escritura redundante, aceptada).
  - 📌 **Versiones propias en el pull y subidas en serie por fichero (2026-11-21).** Caso real: un
    bloque `⚠️ Sync conflict` entre **dos guardados seguidos de la misma línea** hechos en el mismo
    equipo, escrito por un pull que disparó la subida de otro proceso (un `noteflow task report`). Vías:
    (1) **respuesta perdida** — `restWithRetry` reintenta tras un error de red, un timeout (15 s) o un 5xx;
    si el primer intento sí se confirmó, el reintento sale `stale` contra su propia fila; (2) **dos subidas
    del mismo fichero a la vez**, la segunda `stale` contra la fila de la primera; (3) otro proceso del
    equipo (el CLI) subiendo un guardado de la app antes que ella. Hoy:
    - **Subidas en serie por fichero** (`uploadFileRow`, cola `uploadQueues` por relPath; otros ficheros no
      esperan). Cada subida manda la base **de lo que el disco tiene en ese momento** (leída bajo
      `lockedState()` justo antes de enviar, no al encolar): si el disco ya no es el contenido que iba a
      subir → `superseded`, sin enviar; si entretanto un pull o el CLI movieron la base, la subida va sobre la
      nueva o sale `stale` (el pull ya dejó programada la subida de su resultado). Las forzadas no miran la
      base. El cambio de cuenta se comprueba tras la espera (`assertGeneration`).
    - **Regla de "versión propia"** (`ownEchoHashes` → `inFlightHashes` del planificador): una fila remota
      es de este disco solo si coinciden **el hash y el `updated_at`** con una subida **en la red** ahora
      mismo (en memoria) o con una versión del registro persistente **`sent`** del almacén (con su
      `stamp`), y el fichero local no es ya esa versión. El `updated_at` distingue la fila propia de **los
      mismos bytes de otro dispositivo** (test A → B → A: aquí B y luego A, las dos subidas sin red, y el
      móvil sube un B idéntico: tratarlo como eco perdía el cambio del móvil). Ante la duda, no es eco.
      Se retiraron `unconfirmedUploads` y `scheduledSaves` (la vía 3 ya no existe: app y CLI comparten
      base, y el CLI solo sube lo que escribió su comando).
    - **La edición local siempre acaba subiendo:** si el planificador adopta una fila propia y hay otra
      versión del fichero en la red, `reconcileDirThreeWay` programa la re-subida del texto local.
    - Tests: `tests/electron/cloudOwnUploadEcho.test.ts` (también «with the real CLI»: un `noteflow cloud
      push` real que apunta `sent` y mueve la base compartida).
- 📌 **GitHub también sube condicionado:** el GitHub Sync usa como base la del mismo almacén compartido y
  compara en tres vías por fichero (base / GitHub / local): una subida o un borrado sobre un fichero que
  cambió en GitHub desde su base se retiene (op `stale`, pull inmediato), y el pull **fusiona** la carpeta
  con las mismas reglas que Cloud. Base desconocida y un fichero distinto allí ⇒ conflicto (etapa 1). Solo
  con GitHub como backend activo (con Cloud activo GitHub es su espejo y sube incondicional). Detalle y
  residuales en `sync.md` "Subida condicionada".
- **Regla de secciones sueltas (pull por carpeta, necesaria con el cursor por seq):** un ancla y sus
  secciones son subidas independientes y pueden caer en pulls distintos (en cualquier orden).
  (Rige para las carpetas **sin base de ancla**; con base, la rama de tres vías decide cada fila por su
  `seq` frente a la base y el caso queda cubierto sin mirar `updated` — ver "Fusión en tres vías".)
  - El grupo trae el ancla y `shouldApplyRemoteDir` (remota más nueva, o carpeta local inexistente)
    → se escribe el ancla + todas las filas del grupo (como siempre) **+ las secciones que el ancla
    lista, no vienen en el grupo y NO existen en el disco local** (o tienen un upsert pendiente,
    ver "Subidas condicionadas"): `listAnchorSectionFiles` (puro, `cloudSyncLogic.ts`; espejo en
    el CLI) saca `sections[].file` del frontmatter (fallback `<id>.md`, `[]` si la nota está
    cifrada, solo nombres `.md` planos), y `fetchRemoteRows` las pide en **una** petición
    `path_key=in.(…)` con `CLOUD_PULL_COLUMNS`, las descifra y valida (ruta descifrada = la pedida
    + `isSafeCloudRelPath`; respeta `shouldPullSkipFile`). Se piden **antes** de escribir nada: un
    ancla en disco sin sus ficheros de sección hace que el editor los recree vacíos en la siguiente
    edición y los suba por encima de los buenos. Se escriben las que no son tombstone; una sección
    listada que el servidor aún no tiene (subida pendiente en el origen) se deja como esté y llega
    después por la regla de secciones sueltas (su seq será mayor). Cubre el caso "secciones de una
    nota NUEVA en un pull anterior a su ancla" (ese pull las salta porque `fetchRemoteAnchor` aún no
    encuentra ancla). **Fallo de esa petición (HTTP/red) → aborta el pull entero** (`PullAbortError`
    en la app, error marcado `abortPull` en el CLI; el catch por carpeta lo re-lanza) **sin
    persistir `pullSeq` ni `lastSync`**: el pull es idempotente y el siguiente reintenta desde el
    mismo watermark (avanzarlo perdería esa versión remota en este dispositivo). Las filas que sí
    llegan pero no descifran van al retry set (5 intentos); las que no casan con la ruta pedida son
    errores por carpeta permanentes. Ninguna de las dos aborta. **Coste:** una petición extra solo cuando un ancla aplicada lista secciones que
    faltan en disco — no en cada edición: el renderer solo sube las secciones que cambian
    (`src/lib/noteUtils.ts`), y las que ya están en local o están al día o les llega su propia fila
    con seq mayor (regla de secciones sueltas). **Caso límite aceptado:** una sección local
    desfasada en un conflicto en el que el local era estrictamente más nuevo cuando llegó la fila
    remota de esa sección (no se aplicó) y luego llega un ancla remota aún más nueva que no la
    re-sube: se queda la local — rige "la más reciente gana" (LWW) por carpeta, como antes.
  - El ancla del grupo es un **tombstone** → la carpeta se borra solo si todo en ella sigue en su base;
    si no, vuelve entera (ver "Deletes").
  - El ancla no se aplica (ausente del grupo, o no más nueva) y la carpeta local **existe** → cada
    fila de sección del grupo se aplica **individualmente** si `shouldApplyRemoteSection(sección,
    local)` = `updatedAtMs >= localUpdatedMs` (la sección heredó el `updated` de su versión: `>=`
    cubre "misma versión, la sección llegó después"; con ediciones locales propias el `updated` local
    es estrictamente mayor y se respeta). Un tombstone de sección con esa condición → unlink, salvo
    que haya un upsert pendiente de ese fichero (`hasPendingUpsert`). Respeta los guards del journal
    (`shouldPullSkipDir`/`shouldPullSkipFile`). Antes este caso descartaba el
    grupo entero y el contenido de sección se perdía en silencio.
  - Carpeta local inexistente y grupo sin ancla → `fetchRemoteAnchor`; si existe y no está borrada,
    se aplica como ancla nueva (rama de arriba, con la recogida de secciones listadas); si no, se
    salta — las secciones se recuperarán cuando llegue el ancla.
- **Journal (decisión):** reutiliza las transiciones puras de `electron/syncState.ts` pero
  persiste en su PROPIO `userData/cloud-sync-state.json` (los dos backends no deben reproducirse
  ops mutuamente); el sha-cache no aplica (el pull incremental ya evita trabajo). Las **bases** de la
  fusión en tres vías viven en el almacén compartido con el CLI (el fichero lleva una copia para una app
  anterior, ver "Fusión en tres vías"). Pushes con
  claves bloqueadas o offline quedan journaled y drenan tras unlock/reconexión (en el ciclo que dispara
  la unión al canal Realtime — al desbloquear arranca la suscripción, y tras un corte de red el re-join
  —, en un sync manual o, como tarde, en el tick de 5 min)
  (`retrySyncJournal`, mismo contrato que GitHub, salvo que se salta los ops `stale` y sube
  forzados los `force`). Un 403 de RLS (suscripción caducada) se mapea
  a `syncError` accionable, **pausa** el drain de escrituras mientras la entitlement local
  también diga "no cloud" (sin bucle de reintentos) y lanza un `account.refreshEntitlements()`
  fire-and-forget (`markEntitlementBlocked`, salvo que la vista local ya sepa —fresca— que no hay
  `cloud`), cuya respuesta fresca "sin `cloud`" **desactiva Cloud** (`.agents/context/monetization/managed-ai.md` § 3, "Auto-activación…" punto 3).
  Mientras siga activo, el drain pausado **repone `syncError` = error de suscripción** (el pull previo
  del ciclo lo había limpiado), para que la UI y "Sync now" no den por bueno un sync que no puede subir
  nada; el pull sigue permitido. Los logs de consola del motor **no llevan
  relPaths ni dirs** (contienen el título de la nota; los errores de `fs` se loguean solo por su
  `code`, `redactError`); los `syncError` de la UI sí pueden llevarlos (no se loguean).
- Gate de push hasta el primer pull OK (`initialPullStatus`, como GitHub) +
  `flushPendingLocalChanges`: en la PRIMERA sincronización (sin `lastSync` previo) esto sube el
  corpus local entero, metadatos incluidos (condicionados: lo que el servidor tenga y este disco no
  conozca no se pisa, se fusiona). En los arranques siguientes encola los ficheros cuya **base** conocida
  difiere del disco y, sin base, los de las carpetas con `updated` > `lastSync` previo
  (`filesNeedingCatchUp`); un fichero conservado sobre una lápida, solo si ningún diario (de la app o del
  CLI) tiene ya su subida. Con la puerta cerrada **no se sube nada** (tampoco el drain), pero
  `schedulePush`/`pushPathsNow` **sí apuntan el upsert en el journal** (sin timer —
  `planLocalPush` → `'journal'`): así el primer pull ve esas ediciones como pendientes (guards de
  borrado, copias de conflicto) en vez de sobrescribirlas. Metadatos: una edición apuntada con la puerta
  cerrada cuenta como pendiente para `planCloudMetadataRow` (arriba) solo si hay un `lastSync` previo; en
  el **primer pull** de un dispositivo o cuenta se ignora el pendiente (`metadataPendingForPull`) y rige la
  regla del primer reconcile — **copia de seguridad** de lo local y unión por `id` prefiriendo lo remoto /
  gana lo remoto —: si no, un `ui-settings.json`/`note-order.json` de la cuenta A apuntado con la puerta
  cerrada (dispositivo nuevo con e2ee bloqueado, la siembra de `ui-settings` al arrancar, cambio de
  cuenta) se subiría encima de la copia de la cuenta B.
- **Metadatos en el primer pull (sin base — también tras un cambio de cuenta):** antes `templates.json`,
  `folders.json`, `groups.json`, `note-order.json`, `ui-settings.json` y `section-colors.json` se
  sobrescribían sin merge ni copia y el catch-up subía lo sobrescrito. Ahora: antes de sobrescribir
  **cualquier** json cuyo contenido local difiera se copia a `userData/cloud-metadata-backups/<ISO con
  ':'→'-'>/<fichero>` (nunca dentro del dir de notas); los mergeables (`CLOUD_MERGEABLE_METADATA`:
  groups, folders, templates y snippets) reciben la **unión por `id` prefiriendo lo remoto**
  (`mergeMetadataById`) y se sube; los demás: gana lo remoto (con copia). Con base, desde P1, ya no «gana
  lo remoto»: tres vías (arriba, "Metadatos de raíz"). Una entrada borrada en un lado no resucita si el
  otro tiene base; sin base (unión), vuelve desde el otro lado (asumido). Se loguean solo recuentos.
- **Dueño de la cuenta (`settings.cloudSync.userId`):** `disableCloudSync()` conserva
  `lastSync`/`pullSeq`/`pullRetry`/journal (re-habilitar retoma incremental y los deletes pendientes
  no se pierden) — **para la misma cuenta**. `bindCloudSyncToAccount(userId)` (lo llama `main.ts`
  en cada `handleAccountStatusChanged`) y `ensureStateOwner()` (en cada punto de entrada que toca el
  servidor o el journal: enable, `pullNotes`, `retrySyncJournal`, timers de `schedulePush` al
  dispararse, `pushPathsNow`, `scheduleDelete`, `scheduleDeleteDir`) comparan con
  `account.getUserId()`: si el dueño guardado es **otra** cuenta (`shouldResetCloudState`, puro,
  misma semántica que `cliCloudForUser` del CLI) se tira todo lo suyo — `pullSeq`/`pullCursor`/
  `lastSync`/`pullRetry`, journal **vacío** en `cloud-sync-state.json` (los ops de A jamás se
  reproducen en B), cache de claves de nota, timers armados, `initialPullStatus = 'pending'`,
  `entitlementBlocked`/`syncError` — y se guarda el nuevo dueño; el siguiente pull es un primer
  sync (con la copia/merge de metadatos de arriba). **Dueño desconocido** (estado de builds
  anteriores) → se **adopta** sin reiniciar (mismo razonamiento que el CLI, ver "Dueño
  desconocido"); solo se escribe si hay estado que poseer (no se crea `cloudSync` en máquinas que
  nunca usaron Cloud). Sin sesión → no-op. **Cambio de cuenta con trabajo en vuelo:** cada reset
  incrementa una **generación** (`stateGeneration`); `pullNotes`, `retrySyncJournal`, cada timer de
  push, `pushPathsNow`, los borrados y cada subida (`uploadFileRow`, que captura la DEK al empezar) la
  capturan al entrar y la re-comprueban tras cada `await` y antes de enviar cada petición: un pull
  iniciado con la cuenta anterior no persiste **nada** (ni `lastSync`/`pullSeq`/`pullRetry`, ni
  journal, ni `initialPullStatus = 'ok'`, ni catch-up — `AccountSwitchedError`), el drain se corta
  antes del siguiente op y una subida no llega a enviarse. Además la cache de claves de nota se vacía siempre que
  cambia la DEK en uso (se compara una huella sha-256, nunca se guarda otra copia de la DEK): las
  claves de nota de una DEK nunca se envuelven con otra. Las claves no se tocan (lock es acción
  aparte).
- **Origen del dir de notas — la puerta de Cloud (`syncOrigin.cloud`).** El dueño protege el
  **estado** (journal, `pullSeq`): al entrar B se resetea lo de A. Pero no protegía las **notas en
  disco**: tras el reset, el primer sync de B subía en el catch-up todas las notas que vinieron de A. Ahora
  el dir recuerda la cuenta con la que se reconcilió (`syncOrigin.cloud = {userId, email, notesDir}`) y,
  con otra cuenta (o un origen `stale`: el "usar solo las del repo" de GitHub sustituyó las notas) **y
  notas sincronizables en disco**, Cloud no mueve nada —ni pull, ni catch-up, ni drain, ni subidas, ni
  tombstones, ni espejo, ni ciclo/tiempo real— hasta que el usuario elige en el diálogo de origen (fusionar
  / usar solo las de la cuenta, archivando las locales / apagar Cloud). Detalle completo en `sync.md`
  "Origen del dir de notas" → "Puerta de NoteFlow Cloud". Puntos que tocan esta sección:
  - **Siembra:** sin `syncOrigin.cloud` pero con `cloudSync.userId` (instalación previa), ese userId es
    el origen; `bindCloudSyncToAccount` lo registra **antes** del reset que sobrescribe `cloudSync.userId`
    (siempre para el dir de notas por defecto, aunque el proceso use `NOTEFLOW_NOTES_DIR`).
    Si no puede escribirlo, no resetea y todo queda bloqueado (estado de otra cuenta = puerta cerrada).
    Sin origen ni dueño → se adopta sin preguntar (= "Dueño desconocido").
  - **Auto-activación** (login con suscripción, o compra con sesión): `applyAccountTransition` →
    `enableCloudSync` evalúa la puerta; si pregunta, `runCloudSyncCycle` sale pronto y nada sube ni baja
    antes de elegir (el diálogo se abre solo, y la titlebar muestra "Action needed").
  - **"Cancel" del diálogo = Cloud off** (`disableCloudSync` + `stopCloudAutoSync` +
    `dropRestoreSurface('cloud')`), con la sesión iniciada y notas y origen intactos. No se reactiva solo:
    una sesión restaurada al arrancar no es un login (`lastAccountSnapshot`), la baseline de entitlements
    no ve una transición `false→true` (y Cloud off no es una pérdida), y `dropRestoreSurface` borra la
    mitad Cloud de un registro `accountRestore` pendiente (si no, unas entitlements que llegaran tarde lo
    encenderían y volvería a preguntar). Vuelve a preguntar si el usuario enciende Cloud a mano, o en un
    **login nuevo** (que reactiva lo pagado por diseño — aceptado: es el momento de volver a decidir).
  - **"Usar solo las de la cuenta"** marca `syncOrigin.github` `stale` y desconecta GitHub Sync si
    estaba conectado (su repo tiene las notas apartadas).
- **Tiempo real (tramo 3, implementado):** `electron/cloudRealtime.ts` abre un **WebSocket puro**
  (el `WebSocket` global de Node 22 — sin `@supabase/supabase-js` ni `ws`) contra Supabase
  Realtime (protocolo Phoenix, vsn=1.0.0) y se une a un canal con `postgres_changes` sobre
  `public.files` filtrado `user_id=eq.<uid>` (migración `0006_cloud_realtime.sql` añade la tabla
  a la publicación `supabase_realtime`; sin `replica identity full` — `user_id` está en la PK).
  **El payload del evento NO se aplica en caliente** (es ciphertext): es solo una **señal** que
  `main.ts` debouncea (1,5 s — un push ajeno llega como ráfaga de filas) y convierte en un ciclo
  de sync normal (`runCloudSyncCycle`, runner single-flight que funde peticiones — ver "Orden del
  ciclo": auto-unlock managed → skip si hay mutaciones en vuelo → `pullNotes` → `retrySyncJournal` →
  broadcast). Detalles: heartbeat cada
  25 s (ack perdido = reconectar), token JWT fresco en cada reconexión + push `access_token`
  cada 45 min (expiran ~1 h), backoff exponencial con jitter (1 s → cap 60 s, reset al unirse),
  silencioso offline; **cada unión correcta al canal (la primera y cada re-join) dispara también el
  callback de cambio** (`isFreshJoin` en `cloudRealtimeLogic.ts`, testeado) → ciclo de catch-up
  inmediato para lo que cambió con el socket caído, sin esperar al tick de 5 min. Lógica pura (frames/clasificación/backoff) en `cloudRealtimeLogic.ts`,
  testeada en `tests/electron/cloudRealtime.test.ts`. **Ciclo de vida:** corre solo con Cloud
  enabled + sesión + claves unlocked — `syncCloudRealtimeState()` en `main.ts` reconcilia en
  cada transición (choke points: `emitCloudStatusChanged` y `handleAccountStatusChanged`; el
  sign-out lo para). El loop periódico queda como **red de seguridad** cada 5 min
  (`CLOUD_AUTO_SYNC_INTERVAL_MS`: cubre WS caído y drena el journal offline). El estado público
  expone `realtimeConnected` (informativo: icono de rayo del pie de la tarjeta de estado del botón
  de sync de la titlebar; unirse/caerse del canal **no emite evento** — la UI lo lee al refrescar).
