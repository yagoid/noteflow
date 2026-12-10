# NoteFlow Cloud: pull, fusión en tres vías y copias de conflicto

- [Pull incremental por `seq`](#pull-incremental-por-seq)
- [Reintentos del pull (`pullRetry`)](#reintentos-del-pull-pullretry)
- [Fusión en tres vías por fichero](#fusión-en-tres-vías-por-fichero)
- [Versiones propias en el pull](#versiones-propias-en-el-pull)
- [Bootstrap de bases](#bootstrap-de-bases)
- [Carpetas sin base de ancla: regla de secciones sueltas](#carpetas-sin-base-de-ancla-regla-de-secciones-sueltas)
- [Lápida del ancla](#lápida-del-ancla)
- [Copias de conflicto](#copias-de-conflicto)
- [Metadatos de raíz](#metadatos-de-raíz)
- [Residuales asumidos](#residuales-asumidos)

El motor que sube y borra está en `.agents/context/cloud/engine.md`; lo común con GitHub (bases, fusión por
ítems, `note.md` por campos, la edición gana al borrado), en `.agents/context/sync.md`.

## Pull incremental por `seq`

Decisión: `.agents/decisions/cloud-seq-cursor.md`.

- `GET files?…&order=seq.asc&seq=gt.<n>&limit=1000` con **paginación keyset** (la página siguiente desde la
  última `seq` vista, hasta una página corta).
- Tres modos (`planPullQuery`): con `pullSeq` → incremental **con** lápidas; sin `pullSeq` pero con
  `pullCursor` (cursor por `updated_at` heredado) o `lastSync` → **una reconciliación completa** desde `seq` 0
  con lápidas (recupera lo que el cursor viejo se saltó; las reglas de conflicto deciden); sin nada (primer
  sync) → completa con `deleted=eq.false` (sin `lastSync` no hay nada local que una lápida pueda borrar con
  seguridad). Tras el primer pull por `seq` se borra `pullCursor`.
- Nuevo watermark: `nextPullSeq` = máxima `seq` de **todas** las filas de la consulta, también las que fallan
  (esperar por ellas re-bajaría siempre la cola); de lo que falla se ocupa el retry set.
- Las rutas descifradas se sanean (`isSafeCloudRelPath`) antes de tocar disco.
- Las propias escrituras vuelven en el siguiente pull (tienen `seq` nueva) y son no-ops.
- **Abortar sin persistir:** si falla una petición de filas extra (secciones listadas, retry set), el pull
  lanza `PullAbortError` (en el CLI, un error marcado `abortPull`; el catch por carpeta lo re-lanza) y no
  guarda ni `pullSeq` ni `lastSync`: el pull es idempotente y el siguiente reintenta desde el mismo watermark.
  Avanzarlo perdería esa versión remota en este dispositivo.

## Reintentos del pull (`pullRetry`)

- Cada fallo de aplicado va a `settings.cloudSync.pullRetry` (path_key → `{relPath?, attempts}`) en el
  **mismo** `patchSettings` que avanza `pullSeq` (atómico): fallo de carpeta → los path_keys de todas sus filas
  más las traídas para ella; fallo de un JSON de raíz → esa fila; fila que no descifra → su path_key sin
  `relPath`. Las de ruta insegura nunca entran.
- Al empezar cada pull se re-piden por `path_key=in.(…)` (trozos de ≤100) y se mezclan con el lote
  (`mergeRetryRows`; gana la consulta incremental). Si esa petición falla, el pull aborta.
- El set siguiente sale solo de los fallos de este pull (`nextPullRetry`). Se abandonan tras **5** intentos
  las indescifrables y tras **50** las que fallan al aplicarse (`PULL_RETRY_MAX_APPLY_ATTEMPTS`: horas de
  pulls para un bloqueo transitorio como un antivirus, sin que un error permanente, `ENAMETOOLONG` o `EACCES`,
  bloquee el espejo a GitHub ni deje el error para siempre). Lo abandonado se loguea solo como recuento.
- Residual del tope de 50: una carpeta abandonada a medio aplicar (ancla nueva, secciones viejas) ya no se
  reintenta ni muestra error; una edición local posterior la sube mezclada. Asumido: exige un fallo de disco
  persistente durante horas sobre esa carpeta.
- Un pull con errores deja `syncError`, y el error del estado es `syncError ?? (pullRetry no vacío ? «Some
  remote changes could not be applied…»)`: un push posterior que limpie `syncError` no lo esconde.
  `initialPullStatus` pasa igual a `'ok'` (si no, las subidas quedarían bloqueadas para siempre).
- Mientras haya reintentos pendientes, el espejo a GitHub (`sync:mirror-to-github`) se niega
  (`hasPendingPullRetries`): el disco no tiene esas filas. El CLI lo replica en `cliCloud.pullRetry`.

## Fusión en tres vías por fichero

Motivo: la regla por carpeta (gana el `note.md` más nuevo) no sabía sobre qué versión se hizo una edición
local. Un portátil que editaba offline una sección subía en el catch-up la carpeta entera y pisaba las
secciones que otro equipo había editado mientras, sin copia. Lógica pura en `electron/cloudSyncLogic.ts`;
tests en `tests/electron/cloudThreeWay.test.ts` (con un servidor en memoria con la semántica de la 0014).

### Base por fichero

- `{seq, hash}`: la `seq` del servidor de la versión de la que desciende el fichero del disco y `hashForBase`
  (sha-256; el `note.md` sin la línea `updated:` ni los sellos `updated` por sección, las secciones byte a
  byte). Vive en el almacén compartido con el CLI (`.agents/context/sync.md` § "La base y el almacén
  compartido"); un cambio de cuenta lo vacía.
- Se registra cuando el pull **escribe** una fila o comprueba que el disco ya es idéntico (`recordPulledBase`,
  también en las ramas sin base: así se van creando), y cuando la v2 **acepta** una subida
  (`recordUploadedBase`). Se borra al aplicar una lápida, al borrar la carpeta (`dropCloudBasesUnder`) o tras
  una subida sin `seq` devuelta.
- Hash `''` (`TOMBSTONE_BASE_HASH`) = lápida remota sobre la que se conserva una edición local.
- La base solo se mueve cuando el disco ya tiene esa versión, fichero a fichero y bajo el lock de la nota
  (invariantes I1–I3, `.agents/context/sync.md` § "Invariantes").
- **Catch-up:** un fichero con base se encola solo si su hash difiere de la base.
- **Texto de la base** (para fusionar): `userData/cloud-base-content/<hash>` en la app y
  `cli-cloud-base-content/<hash>` en el CLI; cada uno escribe el suyo y lee los dos. El planificador
  **verifica** el hash: un texto que falta o está corrupto, una base `''` o `UNKNOWN_BASE_HASH` → fusión de
  dos vías (no se pierde nada, pero una línea borrada en un lado puede volver).

### La rama (`reconcileDirThreeWay` → `planThreeWayDir`)

Sustituye a las ramas sin base cuando la carpeta existe en local y su `note.md` tiene base. Va **después** de
la lápida del ancla (§ "Lápida del ancla") y del caso «carpeta local inexistente» (nota nueva → rama sin
base, que ya registra bases).

1. **Antes de escribir nada** pide en una petición (`fetchRemoteRows`) las secciones que lista el ancla
   remota, no vienen en el lote y faltan en disco (o están pendientes aquí sin base). Fallo → `PullAbortError`.
2. **Síncrono desde aquí** (no se intercala ninguna subida, timer ni guardado): lee la carpeta entera y
   planifica cada fila de sección (`planFileReconcile`):
   - sin base → la regla histórica por sección (`planLegacySection`), **salvo** si el fichero no existe aquí
     (y no hay borrado pendiente) → se aplica siempre: no hay nada local que perder, y saltarlo dejaba el ancla
     listando una sección sin fichero que el editor recreaba vacía y subía en blanco;
   - eco de una versión propia → se adopta como base (§ "Versiones propias en el pull");
   - `seq < base.seq` → *outdated* (una subida propia ya fue más allá): se ignora;
   - `seq = base.seq` → *keep* (el remoto no cambió); si lo local cambió se sube sobre esa base (se re-encola
     si su op es stale o no tiene op);
   - sin cambio local (hash = base y sin upsert pendiente) → *apply*; mismo contenido → *adopt*;
   - lápida sobre un cambio local → *keep-local* (base = `seq` de la lápida con hash `''`, re-subida y marca
     `revived`; solo si lo de aquí difiere de su base);
   - distinto en los dos lados → **fusión por ítems** en la nota (`mergeSectionText`,
     `.agents/context/sync.md` § "La fusión de una sección, por ítems"); un `agent.md` sin base se fusiona por
     bloques, nunca por fechas. Se escribe el resultado, la base pasa a la remota y la sección se re-sube sobre
     esa `seq`.
   - **Red de seguridad:** nota cifrada (`encryption:` en el ancla local o remota) o fusión que lanza → la
     remota a la nota y la local a una copia de conflicto con **solo esas secciones** (`onlySections`).
   - Las secciones con un borrado pendiente no se tocan.
3. **Ancla:** `mergeAnchors` → `mergeAnchorTexts` (`electron/anchorMerge.ts`) con el texto de la base, campo a
   campo (`.agents/context/sync.md` § "`note.md`, por campos"). En todas las ramas se vuelven a listar las
   secciones cuyo cambio local se conserva y las reescritas desde el remoto sobre un fichero que faltaba; si
   no, la edición quedaría en un fichero que no lista nadie. Si la carpeta conserva cambios locales y el
   `updated` local es posterior, el resultado lleva el local (el ancla del servidor debe decir cuándo cambió
   la nota por última vez). Ancla cifrada o ilegible en conflicto → gana la remota entera y la carpeta local
   entera va a la copia. Paso 3b: cada bloque de `agent.md` toma el estado de la línea de su tarea
   (`agentDocWithLineStates`).
4. **Ejecución:** copia primero (si falla, retry set y nada escrito); los upserts que se van a completar se
   marcan stale y se cancelan sus timers (persistido: si el aplicado falla a medias, el drain no los sube);
   después borrados, escrituras (**secciones primero, `note.md` el último**), bases, settles y re-subida
   (`schedulePushUnguarded`, que quita `stale`) de todo lo que acaba distinto del servidor; el ancla fusionada
   sube con base = `seq` remota.

### Marcas de conflicto

- Decisión: las dos versiones van **en la misma nota**, entre marcas ⚠️, nunca en una nota aparte, y solo
  para el mismo texto escrito distinto en los dos lados.
- La marca nombra al **equipo que fusionó** (`os.hostname()`; en el CLI, `+ " (CLI)"`) y la hora local, nunca
  «este dispositivo»: el texto se sincroniza y lo leen los demás. Plantillas en `electron/i18n.ts`
  (`sync.conflictMarkers`), resueltas con `sectionConflictLabels` en el inyector de `main.ts`; en el CLI,
  `SECTION_CONFLICT_LABEL_TEMPLATES` según `settings.language`.
- Aviso: `CloudSyncStatus.conflictMerges` → `ActiveSyncStatus.conflictMerges` (mismo tipo y vida que
  `conflictCopies`). Una fusión limpia no avisa.

## Versiones propias en el pull

- Una fila remota es de este disco solo si coinciden **el hash y el `updated_at`** con una subida que está en
  la red ahora mismo (en memoria) o con una versión del registro persistente `sent` del almacén, y el fichero
  local no es ya esa versión (`ownEchoHashes` → `inFlightHashes`). El `updated_at` distingue la fila propia de
  los mismos bytes subidos por otro dispositivo (A → B → A). Ante la duda, no es eco.
- Si el planificador adopta una fila propia y hay otra versión del fichero en la red, se programa la re-subida
  del texto local: la edición local siempre acaba subiendo.
- Sin eco reconocible (el `updated_at` cambió, o el registro `sent` no llegó a guardarse) se fusiona como con
  otro dispositivo: a lo sumo un bloque ⚠️ de más, nunca pérdida. Contexto: `.agents/context/sync/edge-cases.md`
  § "Versiones propias".

## Bootstrap de bases

Decisión: `.agents/decisions/cloud-bases-bootstrap.md`.

- `needsBasesBootstrap`: dispositivo con estado previo (`pullSeq`, `pullCursor` o `lastSync`) y sin
  `settings.cloudSync.basesBootstrapped` → ese pull es una reconciliación completa desde `seq` 0 con lápidas
  (`planPullQuery(s, {bootstrapBases: true})`) y toda carpeta local va por la rama de tres vías con bases
  sintetizadas (`synthesizeBootstrapBases`) para los ficheros sin base real:
  - fila **ya vista** (`seq` ≤ el watermark previo y fuera del retry set) → base real, persistida. Local
    idéntico → nada; distinto → cambio local, se conserva y se sube. Una lápida ya vista no recibe base;
  - fila **no vista** → base supuesta solo para el plan: si el fichero tiene upsert pendiente o la carpeta
    tiene ediciones no apuntadas (`note.md` sin op con `updated` > `lastSync`) → `UNKNOWN_BASE_HASH` (idéntico
    = adopt; distinto = fusión de dos vías, nunca se pisa en silencio); si no, el local se toma como no
    cambiado y se aplica el remoto.
- `basesBootstrapped = true` se escribe en el mismo patch que avanza `pullSeq`, en todo pull correcto. Las
  bases reales tienen prioridad sobre las sintetizadas.
- Las carpetas que fallan guardan el contexto de la siembra en `settings.cloudSync.basesBootstrapPending`
  (`{seenSeq, lastSyncMs, retryKeys, dirs}`); cada pull lo aplica a esas carpetas cuando vuelven y las quita
  al reconciliarlas. Un cambio de cuenta borra los dos campos.
- Coste: baja el corpus entero una vez y lee cada carpeta local.

## Carpetas sin base de ancla: regla de secciones sueltas

Rige cuando el `note.md` de la carpeta no tiene base. Un ancla y sus secciones son subidas independientes y
pueden llegar en pulls distintos, en cualquier orden.

- **El ancla se aplica** (`shouldApplyRemoteDir`: remota más nueva, o carpeta local inexistente) → se escriben
  el ancla, las filas del grupo y las secciones que el ancla lista, no vienen en el grupo y no existen en
  disco o tienen un upsert pendiente (`listAnchorSectionFiles`: `sections[].file` del frontmatter, fallback
  `<id>.md`, `[]` si la nota está cifrada; se piden en una petición con `fetchRemoteRows` y se valida que la
  ruta descifrada sea la pedida). Se piden **antes** de escribir nada: un ancla en disco sin sus ficheros hace
  que el editor los recree vacíos y los suba encima de los buenos. Una sección listada que el servidor aún no
  tiene llega después con su propia fila. Las que no descifran van al retry set; las que no casan con la ruta
  pedida son errores de carpeta.
- **El ancla no se aplica** y la carpeta existe → cada sección del grupo se aplica sola si
  `shouldApplyRemoteSection` (`updated` remoto ≥ local: `>=` cubre «misma versión, la sección llegó después»;
  una edición local tiene `updated` estrictamente mayor). Una lápida de sección con esa condición borra el
  fichero salvo que tenga un upsert pendiente (`hasPendingUpsert`); si la lápida es más nueva que la versión
  local, ese upsert pasa a `force`. Se respetan los guards del journal (`shouldPullSkipDir`/`shouldPullSkipFile`).
- **Carpeta inexistente y grupo sin ancla** → `fetchRemoteAnchor`; si existe y no está borrada se aplica como
  ancla nueva; si no, se salta (las secciones llegarán con el ancla).
- **El pull completa las subidas pendientes:** cuando deja una ruta con el contenido del servidor, cancela su
  timer y completa su upsert (`settlePathUpload`). Al aplicar un ancla entera pide también las secciones
  listadas con upsert pendiente, las escribe y completa todo bajo la carpeta (`settleDirUploads`). Antes de la
  primera escritura marca stale los upserts pendientes de la carpeta (`journalMarkDirStale`, persistido):
  trampa vista, si el aplicado fallaba a medias, un upsert vivo de una sección se drenaba con el contenido
  perdedor y el `updated` del ancla recién escrita, un empate que el servidor acepta, y pisaba la sección nueva.
- Caso límite aceptado: una sección local desfasada que no se aplicó por ser el local más nuevo, y luego un
  ancla remota aún más nueva que no la re-sube → se queda la local (gana la más reciente por carpeta).

## Lápida del ancla

Se evalúa antes que la rama de tres vías, con base o sin ella.

- **Sin subidas pendientes:** la carpeta local solo se borra si **todos** sus ficheros siguen en su base
  (`tombstonedDirState` = `at-base`), bajo el lock de la nota y comprobando que nada cambió desde la decisión.
  Si algo es solo de aquí (apuntado o no: el CLI, la app cerrada) o una sección se escribió allí después de la
  lápida, la nota vuelve entera (`uploadDirOverTombstones`: sube encima de sus lápidas, sobre su `seq`).
- **Con subidas pendientes** (`planAnchorTombstone`):
  - alguna no stale → se conserva y `requeueDirForUpload` re-encola **todos** los `.md` de la carpeta con
    subida forzada (la lápida es más nueva que la edición por diseño y una condicionada se rechazaría). Todos,
    no solo el pendiente: si no, los demás recibirían un ancla sin sus secciones;
  - todas stale **y** el `updated` local no es posterior a la lápida → `'lost'`: el servidor ya dijo que la
    versión local perdió contra una más nueva, ahora borrada. Se guarda la edición en una copia de conflicto y
    se borra en local (resucitarla revertiría un borrado con contenido que el servidor rechazó);
  - `updated` local posterior al borrado, o desconocido → se conserva y se re-sube forzada: el journal no ve
    todas las ediciones (las hechas con Cloud apagado o desde el CLI), y un borrado más antiguo las eliminaría.
- Trampa que motivó el guard del journal: B edita N y su subida falla; B sube otra nota y `lastSync` pasa por
  encima del `updated` de N; A borra N; el pull de B borraba N y el reintento descartaba el upsert porque el
  fichero ya no existía.

## Copias de conflicto

Se usan en las carpetas sin base de ancla, en la lápida `'lost'` y con el ancla cifrada o ilegible. Con base,
el conflicto de una sección se fusiona en la nota y la copia (solo de esas secciones) es la red de seguridad.

- **Requisito: la edición tiene que estar en el journal** (`.agents/context/cloud/engine.md` § "Journal y
  puerta de push"). Descartada a propósito la heurística «`updated` local > `lastSync` ⇒ candidata»: daría
  copias espurias cuando otro dispositivo edita encima de una edición propia ya subida.
- **Cuándo:** antes de sobrescribir (rama de ancla aplicada, si la carpeta local existe, tras traer las filas
  y antes del marcado stale; rama por secciones, antes de escribir una sección remota sobre un fichero con
  upsert pendiente, evaluando solo los ficheros que se van a sobrescribir) o antes de borrar (lápida `'lost'`).
- **Decisión** (`preserveConflictCopy` → `conflictCopyCandidates` → `planConflictCopy`): hace falta copia si
  alguna ruta pendiente sin `conflictCopied` existe en local y difiere de lo que dejará el servidor. El
  `note.md` se compara sin la línea `updated:`; las secciones, byte a byte; idéntico = eco de la propia subida.
  Notas cifradas: casi siempre se copian (re-cifrar cambia el IV); asumido y seguro, main no puede descifrar.
- **La copia** (`buildConflictCopy`): la carpeta local entera con `id` nuevo, título `"<título> (conflict copy
  YYYY-MM-DD HH:mm)"` (sufijo localizado, `sync.conflictCopy` de `electron/i18n.ts`) y `updated` = ahora; el
  resto del frontmatter se conserva (una nota cifrada sigue cifrada con la misma contraseña). Dir con la regla
  de `noteDirname` (los tres espejos del formato). Si la escritura falla a medias se borra lo creado y se
  lanza: la carpeta original no se toca en ese pull. Se sube por el camino normal
  (`schedulePushUnguarded`: el primer pull corre con la puerta cerrada).
- **Dedupe:** los ops quedan marcados `conflictCopied`; un reintento del aplicado no copia otra vez; una
  edición nueva quita la marca.
- **Aviso:** `CloudSyncStatus.conflictCopies` (solo en memoria, acumulado hasta descartarlo) →
  `ActiveSyncStatus.conflictCopies`, compartido con GitHub; se descarta con `sync:dismiss-conflict-copies` y se
  limpia al cambiar de cuenta y al apagar Cloud. Escritura y tipo compartidos en `electron/conflictCopy.ts`.
- Residuales: las ediciones con Cloud apagado o del CLI con la app cerrada no son candidatas; la comparación del
  ancla es textual (otro cliente que formatee el YAML distinto da una copia espuria, segura); la copia conserva
  `favorited`, `expiresAt` y las alarmas (pueden sonar dos veces); sin `note.md` local no se copia.

## Metadatos de raíz

La decisión por fila es la de GitHub (`planCloudMetadataRow` en `electron/githubMetadata.ts`, espejo en el
CLI; `.agents/context/sync.md` § "Metadatos de raíz con base"). Lo propio de Cloud:

- **Sin base** (primer pull, también tras un cambio de cuenta): antes de sobrescribir un JSON cuyo contenido
  local difiere se copia a `userData/cloud-metadata-backups/<ISO con ':'→'-'>/<fichero>`, nunca dentro del dir
  de notas. Los fusionables (`CLOUD_MERGEABLE_METADATA`: grupos, carpetas, plantillas y snippets) reciben la
  unión por `id` prefiriendo lo remoto (`mergeMetadataById`) y se suben; el resto: gana lo remoto (con copia).
  Con una subida pendiente de antes de tener bases: unión ganando lo local.
- Una entrada borrada en un lado no resucita si el otro tiene base; sin base (unión) vuelve. Asumido.
- Base sin texto guardado y fichero distinto: con una subida pendiente, unión ganando lo local (la versión
  remota se guarda aparte); con el almacén leído del `.bak`, se aplaza (retry set, hasta 3 pulls); si no, la
  regla sin base.

## Residuales asumidos

- Un op stale cuya versión más nueva en el servidor es una lápida que el pull ya no aplicará (llegó en un pull
  anterior, o el primer sync no trae lápidas) se queda en el journal: la nota sigue solo en local y una
  edición nueva la re-sube y la resucita. Pasa con el corpus de un segundo dispositivo que aún tenía notas
  borradas en otro: ya no las resucita en remoto, pero tampoco las borra en local.
- Carpetas sin base de ancla: una edición local pendiente más nueva que una versión remota nunca vista se
  decide por fechas, sin copia. El bootstrap deja con base toda carpeta sincronizada.
- `noteflow cloud pull` con una edición offline en el journal de la app: el CLI solo conoce sus pendientes,
  pero las bases son las mismas; el fichero que difiere de su base se conserva y se sube, o se fusiona. Sin
  base, la regla de fechas lo puede sobrescribir sin copia.
