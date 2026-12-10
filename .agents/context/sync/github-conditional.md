# GitHub Sync: subida condicionada y camino de conflicto

- [Tres vías por fichero](#tres-vías-por-fichero)
- [Solo con GitHub como backend activo](#solo-con-github-como-backend-activo)
- [Push condicionado](#push-condicionado)
- [Al retenerse](#al-retenerse)
- [Borrados condicionados](#borrados-condicionados)
- [Pull: camino de conflicto](#pull-camino-de-conflicto)
- [Pushes propios durante un pull](#pushes-propios-durante-un-pull)
- [Aviso y residuales](#aviso-y-residuales)

Una subida o un borrado de GitHub se decide contra la **base** de cada fichero, no contra el sha actual del
remoto: ese sha es solo el token de concurrencia de la Contents API, no «la versión que este disco tenía», y
usarlo hacía que una edición sobre una versión vieja pisara en todas partes la de otro dispositivo sin copia
ni aviso. Lógica pura en `syncState.ts` (tests en `tests/electron/githubConflict.test.ts`; flujo completo
contra un GitHub simulado en `tests/electron/githubConditionalSync.test.ts`). La regla común de la edición
frente al borrado está en `.agents/context/sync.md` § "La edición gana al borrado"; el resto de GitHub Sync
(cola de mutaciones, journal, pull), en `.agents/context/sync/github.md`.

## Tres vías por fichero

Por fichero de nota (`<dir>/<file>.md`) y por JSON de raíz: **B** = base (del almacén compartido), **R** =
sha en GitHub ahora (GET de la Contents API en el push, tree en el pull; `null` = ausente), **L** = sha del
contenido local. `planConditionalUpsert`: R = L → `identical` (sin PUT); R ausente o R = B → `put`; si no →
**`conflict`**, también con **base desconocida** (nada dice que este disco tuviera esa versión) y también si
lo que se sube **es** la base (reenviar una versión vieja revertiría el cambio remoto). Excepción a «R
ausente → `put`»: un fichero de nota que **tenía** base y GitHub ya no tiene (404) se retiene para el pull
(se borró allí: el pull decide si el borrado se queda o gana la edición; una nota borrada entera vuelve
entera, `restoreRemoteDir`).

## Solo con GitHub como backend activo

`isConditionalMutation`: no forzado, fichero de nota o JSON de raíz y `!isCloudSyncEnabledFailClosed()`,
evaluado al **ejecutar** la mutación. README y marcador `.noteflow-format`: incondicionales. Con Cloud activo
GitHub es el espejo de solo escritura: subidas incondicionales, `mirrorToGitHub` forzado (`force: true`) y el
pull sin camino de conflicto (`conflictsAllowed = shouldRefreshSections(...)`).

## Push condicionado

`upsertRemoteFileNow`, dentro de la cola:

1. **Comprobación de disco:** si el fichero ya no es el contenido capturado (o no existe) → `'superseded'`:
   sin PUT, sin tocar el journal, sin error (una edición posterior arma su propio timer; un pull que resolvió
   la carpeta escribió otra versión). Se repite justo antes del PUT, porque un pull de este proceso o del CLI
   puede haber movido disco y base durante las peticiones.
2. Un `note.md` que deja de listar secciones cuyo borrado GitHub no ha confirmado → `'held'` (se borra
   primero); uno que deja una sección que volvió a existir en GitHub (`dropsSectionBackThere`) → retenido.
3. `planConditionalUpsert`. Antes de decidir, una versión de GitHub que este disco envió sin ver la respuesta
   se adopta como base (`adoptSentVersion`, registro `sent`). Un `note.md` rechazado cuyo único cambio son
   los sellos `updated` se asienta sin pull (`settleRefusedAnchor`: `done` o una subida más con el `updated`
   máximo, hasta 3 intentos por 409/422) y el disco toma el `note.md` asentado solo si sigue siendo el que se
   subió.
4. Antes del PUT se apunta en `sent`; un 4xx lo quita. Tras el PUT se guarda la base con su texto
   (`recordPushedBase`), salvo que el asiento del `note.md` diga que GitHub cambió otra cosa: entonces la base
   se queda y la trae el pull. Un `note.md` propio que aterriza quita las marcas `revived` que lista. El
   reintento por 409/422 re-entra y re-evalúa.

## Al retenerse

`holdBackForRemoteChange`: el op se marca `stale` (se re-crea si faltaba), **sin** `syncError` ni bump de
`lastSync`, y `onRemoteConflict` hace que `main.ts` lance un **pull de GitHub en ~3 s** (debounced; solo con
GitHub activo y el pull inicial OK; se re-arma mientras haya mutaciones en vuelo). Un borrado de sección
retenido retiene también el `note.md` que ya no la lista. El drain **se salta** los ops `stale`; una nueva
edición local re-registra el op y le quita el `stale`.

## Borrados condicionados

- **Sección** (`removeRemoteFileNow`, `planConditionalDelete`): se borra si GitHub sigue en la base o en lo
  que el disco tenía al borrar (`SyncJournalOp.disk`); si no → `stale`. Si el fichero volvió a este disco
  (otro proceso tomó la versión remota) tampoco se borra.
- **`deleteDir`** (`deleteRemoteDirNow`): lanza **antes de borrar nada** si algún blob de la carpeta no es ni
  su base ni lo que el disco tenía (`remoteDirChangesSinceBase`) → `handleDeleteDirConflict` completa el
  `deleteDir` y **borra las bases de la carpeta**, así que el siguiente pull (pedido al momento) la vuelve a
  bajar entera: la edición remota gana al borrado local. Los blobs se borran luego forzados, el `note.md`
  primero; si su DELETE falla, se para, y si alguien repone el `note.md` a mitad, se reponen las secciones ya
  borradas (`undoRemoteDirDelete`).
- Los borrados del espejo siguen forzados.

## Pull: camino de conflicto

Por carpeta remota, tras `shouldPullSkipDir` y **antes** del salto por caché, solo si la carpeta existe en
local. Se evalúa solo cuando algún blob listado difiere de su base (o una base desapareció del tree) o hay un
op `stale` bajo la carpeta: cero lecturas de disco en el estado estable. Se toman todos los ficheros (tree ∪
bases ∪ disco) con sus tres shas; los que en local ya **son** el blob listado se adoptan como base sin
petición.

- `planGithubDirConflict` decide **conflicto** (op `stale` o algún conflicto de tres vías; no necesita
  journal, así que cubre ediciones del CLI con la app cerrada) o **fast-forward** (algún fichero con base
  cambió en remoto y todo fichero local sigue en su base, ya es igual al remoto, o no existe y no tiene base).
  El fast-forward aplica la carpeta remota **diga lo que diga `updated:`**, salvo que el `note.md` de GitHub
  deje de listar una sección viva con prueba de edición (`dropsLiveSection`): entonces se fusiona.
- `resolveRemoteDirConflict`, aplazando (`incomplete`, sin tocar nada) ante: mutaciones propias en vuelo; un
  GET fallido; una lectura desfasada de un PUT propio; una versión enviada cuyo autor no se puede saber; un
  fichero leído con **otro sha que el del listado**; un blob de base que no se puede leer ahora. Los ficheros
  se leen uno a uno, y un comando que escribe entre dos lecturas mezclaría versiones (y pondría en
  `agent.md` el estado de una línea vieja); tras 3 aplazamientos seguidos por eso (`MIXED_READ_DEFERRALS`,
  por carpeta y en memoria) la carpeta se lee por los shas del listado, una versión coherente quizá algo más
  vieja. El pull del CLI aplaza igual en `githubPullMergeDir`: lo dice (`… changed on GitHub while it was
  read — run 'noteflow pull' again`), no cuenta la carpeta como bajada (`unpulled`) y el pull previo de un
  comando `task` lo avisa como pull incompleto.
- Un fichero **sin base** cambiado en los dos lados se toma por no tocado aquí solo si nada dice que se editó
  (sin subida pendiente y `note.md` no más nuevo que el último sync) y su contenido local es uno que GitHub
  tuvo; si no, dos vías. Un blob de base que GitHub no tiene (404) cuenta como base desconocida.
- **Todo síncrono y bajo el lock de la nota** desde ahí (`withNoteLockNow`; ocupado → aplaza): relee carpeta
  y bases (`lockedState`; almacén ilegible, bases movidas desde el listado o Cloud activado a mitad → aplaza)
  y **re-planifica**.
- **Conflicto** → `mergeGithubConflictDir` → `planGithubDirMerge` (`electron/githubMerge.ts`), que adapta los
  shas al **mismo planificador que Cloud** (`planThreeWayDir`). Se escribe el resultado, los blobs remotos
  pasan a ser las bases, se completan los ops de la carpeta, un fichero remoto que la fusión dejó borrado aquí
  se apunta como `delete`, y **todo lo que acaba distinto de GitHub se re-sube** por `schedulePushUnguarded`
  (secciones antes que el `note.md`). Un fichero local que existe pero no se lee (EBUSY de
  OneDrive/antivirus) no se fusiona: camino histórico, nunca «borrado aquí». Las marcas de conflicto nombran
  al equipo que fusiona y la hora (`setConflictMarkerLabels`).
- **Camino histórico** (sin fusión: ancla cifrada, ilegible o ausente en un lado, fichero ilegible, fusión
  que lanza): candidatos a copia = ficheros locales cambiados desde su base (o sin base), ninguno si todos los
  upserts pendientes ya están `conflictCopied`; `planConflictCopy` contra el remoto; si hace falta,
  `writeConflictCopy`, se sube y se avisa. Luego se escribe la carpeta remota entera (ancla primero), se
  borran las secciones locales que el remoto no tiene (un `agent.md` local se queda salvo que se borrara
  allí) y se toman los shas remotos como base.
- Un op `stale` de una carpeta que ya **no existe** en el remoto (listado completo) pierde el flag
  (`journalClearStale`): el drain la re-sube (la edición local gana al borrado remoto) en vez de quedar
  atascado.

## Pushes propios durante un pull

El pull lista el tree una vez y trabaja un rato; un PUT propio que aterriza entretanto mueve su base mientras
el listado aún muestra el blob anterior. Cada mutación propia sube un contador por ruta y por carpeta
(`noteOwnRemoteMutation`); el pull (y `deleteRemoteDirNow`) captura el contador antes del listado y **no
evalúa conflictos ni mueve bases** de nada mutado después (`dirMutatedSince`). Lo mismo con lo que movió
**otro proceso** (el CLI) desde el listado (`readListingBases`). Una lectura desfasada de GitHub (el árbol o
la Contents API devolviendo aún el blob que un PUT propio acaba de reemplazar, hasta 60 s: `replacedShas`)
aplaza la carpeta y evita que la regla de borrado toque una nota recién subida.

## Aviso y residuales

- Aviso: el mismo que Cloud (`.agents/context/sync/provider.md` § "Sync manual y estado del botón de sync");
  `SyncStatus.conflictCopies`, `unencryptedCopies` y `conflictMerges`, solo en memoria, acumulados hasta
  *Dismiss*, se limpian en `disconnectGitHub()`.
- Residuales asumidos: sin ninguna base de la carpeta (primera conexión, estado perdido) rige la regla LWW
  por `updated:`; una versión enviada cuyo autor no se puede averiguar da a lo sumo una fusión de más; el
  ancla y las secciones se suben en commits separados, así que si una sección pasa la comprobación y el ancla
  no, el remoto queda con la sección nueva y el ancla de allí hasta la fusión (nada se pierde); el camino de
  conflicto no mira `updated:`.

