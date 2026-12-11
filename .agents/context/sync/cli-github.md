# Sync: el CLI con GitHub

- [El CLI con GitHub](#el-cli-con-github)
- [Origen del dir de notas en el CLI](#origen-del-dir-de-notas-en-el-cli)
- [`lastSync` en el CLI](#lastsync-en-el-cli)
- [Subida condicionada](#subida-condicionada)
- [Fusión de una carpeta cambiada en los dos lados](#fusión-de-una-carpeta-cambiada-en-los-dos-lados)
- [`noteflow pull` decide fichero a fichero](#noteflow-pull-decide-fichero-a-fichero)
- [`noteflow push`](#noteflow-push)
- [Borrados desde comandos](#borrados-desde-comandos)
- [Metadatos en `noteflow pull`](#metadatos-en-noteflow-pull)

## El CLI con GitHub

`noteflow login/push/pull` (`cli/noteflow.js`) escriben en `settings.githubSync`. En Windows es el **mismo
`settings.json`** que la app; en Linux/macOS el CLI usa `~/.config/noteflow` y la app su userData
(`~/.config/NoteFlow` / `~/Library/Application Support/NoteFlow`): ficheros distintos
(`.agents/context/architecture.md` § "Modelo de almacenamiento").

Las bases son las del almacén compartido con la app y las reglas comunes (fusión por ítems, «la edición
gana al borrado», coordinación con la app, diferencias deliberadas app ↔ CLI) están en
`.agents/context/sync.md`. Las escrituras de los comandos siguen el ciclo NoteWrite
(`.agents/context/cli/core.md` § "Escrituras del CLI: NoteWrite"). El cliente Cloud del CLI:
`.agents/context/cloud/cli.md`.

## Origen del dir de notas en el CLI

La regla de la app está en `.agents/context/sync/origin.md` § "Origen del dir de notas". El CLI lee y
escribe el mismo `settings.syncOrigin` (en Windows, el de la app) con un espejo puro de
`electron/syncOrigin.ts` (`decideOrigin` y sus auxiliares), incluidas las partes aditivas del contrato que
la app también implementa:

- `stale: true` (origen guardado `stale` + notas sincronizables ⇒ preguntar aunque la identidad coincida;
  sin notas ⇒ adoptar con reseteo, `stale-empty`). El CLI **nunca** escribe `stale` (solo la app, en su
  «usar solo lo remoto») y toda adopción lo quita.
- `cloud.email` (etiqueta de los mensajes) y `notesDir`.

### Paridad CLI ↔ app

`tests/cli/syncOrigin.test.ts` pasa las mismas entradas por los dos módulos y compara las respuestas
(identidades guardadas × identidad que entra × notas en disco × dir; ajustes válidos y malformados; ida y
vuelta entre los dos; y las dos puertas del CLI sobre un `settings.json` real frente a la decisión de la app).
Diferencias **deliberadas**, fijadas en ese test:

1. `withSyncOrigin` al readoptar la **misma** identidad: los dos conservan el `repoId` guardado si la
   identidad nueva no lo trae (perderlo dejaría el repo comparándose solo por nombre) y ninguno conserva
   `stale`; el CLI conserva además el `email`, el `notesDir` y los campos desconocidos que falten, y la app
   escribe el resto del registro nuevo.
2. La app etiqueta la identidad con su dir y por eso reescribe un registro de la misma identidad **sin**
   `notesDir` para añadírselo; la puerta del CLI lo deja como está (los dos lo leen como del dir por
   defecto).
3. La regla del dir va **antes** de `decideOrigin` en el CLI (`originPlacement` → `other-dir`) y **dentro**
   en la app (`foreign-dir`): mismo resultado.
4. La siembra de Cloud del CLI conoce además su propio dueño (`cliCloud.userId`, y el de la sesión anterior
   en `cloud login`).

### Seguridad de los tests de origen

Los tests que vacían, archivan o borran en un dir de notas (`tests/cli/syncOrigin.test.ts`,
`tests/cli/originGate.test.ts`, `tests/electron/syncOriginGithub.test.ts`,
`tests/electron/syncOriginCloud.test.ts`) derivan ese dir del temporal del test de forma **explícita**
(`defaultNotesDir(home)`), nunca de `os.homedir()` (el mock del home solo sirve para que el módulo bajo
prueba vea ese dir como «por defecto»), y pasan por `assertInsideTmp` (`tests/helpers/tmpGuard.ts`) antes de
cualquier `rmSync` o escritura. Motivo: si el mock dejara de aplicar, el test debe fallar en vez de tocar
`~/noteflow-notes`.

### `notesDir` en el CLI

La regla y su motivo son comunes con la app: `.agents/context/sync/origin.md` § "Un registro por dir de
notas". En el CLI:

- Toda adopción escribe `notesDir` (`path.resolve` del dir, sin separador final), también la siembra de
  Cloud. Un registro sin él es del dir por defecto.
- La regla va antes de `decideOrigin` (`originPlacement`): registro de **otro** dir, o sin registro y dir
  actual ≠ por defecto ⇒ `proceed` **sin** adoptar ni escribir; `origin merge` no tiene nada que resolver y
  `origin` dice de qué dir es el registro.
- `withSyncOrigin` conserva las claves desconocidas de `syncOrigin` y de settings y, al readoptar la
  **misma** identidad, los campos extra del registro (y un `repoId`/`email` que la identidad nueva no
  traiga); otra identidad ⇒ registro nuevo solo con los campos conocidos.

### La puerta (`evaluateGithubOrigin()`)

- Derivada en cada llamada, sin caché: ve lo que la app haya cambiado (decisión:
  `.agents/decisions/sync-origin-gate-derived.md`). Identidad = `settings.githubSync` (`owner`/`repo` +
  `repoId` si está guardado: `login` lo toma del `GET /repos/{o}/{r}` que ya hace `ensureRepo`, o del
  `POST /user/repos` si lo crea; push/pull no hacen GET extra).
- `settings.json` ilegible ⇒ `unreadable`. `cloudSync.enabled` (la app usa Cloud, GitHub es su espejo) ⇒
  abierta **sin tocar** `syncOrigin.github`. Con el CLI enrutado a Cloud (`cloudActive()`) GitHub no se
  evalúa.
- Las decisiones `proceed` que adoptan se escriben ya, con `adoptGithubOrigin`, en el mismo orden estricto
  que la app: settings legible → `cli-github-state.json` reescrito `{}` con una escritura que propaga errores
  → **un** read-modify-write de settings que quita `lastSync`/`remoteFormatMigratedAt` del `githubSync`
  **leído del fichero** y fija el origen; rechaza si el `githubSync` releído ya no es la conexión evaluada.
  Un fallo ⇒ `unwritable`, cerrada.
- **Dónde se comprueba:** `cmdPush` y `cmdMigrate` (exit 1 antes de cualquier petición; `migrate` no migra ni
  en local), `cmdPull` (lanza; `pullAfterLogin` lo captura), `syncPushNoteFiles` (no sube, avisa y el
  comando no falla), `cmdDelete` y `cmdSectionDelete`. `cmdDelete` evalúa la puerta **antes** de borrar la
  carpeta: borrar la última nota no puede convertir «notas de otro remoto» en «sin notas ⇒ adoptar»; cerrada
  ⇒ borrado solo local. `group/folder delete` solo tocan GitHub vía `syncPushNoteFiles`.

### `login`, resolver y Windows

- **`login`** guarda la conexión y llama a `githubOriginAfterLogin`: con `cloudSync.enabled` adopta el repo
  sin preguntar (y limpia su `stale`, como el Device Flow de la app en ese estado); con el CLI en Cloud no
  evalúa; cerrada ⇒ **sin** pull, lo explica y sale con 0 (el login sí se hizo); `--merge` adopta y sigue
  con el pull (con `--no-wait` se guarda como `merge: true` en el grant pendiente `cliGithubLogin` y lo
  aplica `--finish`).
- **Resolver:** `noteflow origin merge` (backend activo, mismo enrutado que `push/pull`). Si `githubSync` no
  tiene `repoId` lo pide antes con `GET /repos/{o}/{r}` (como `resolveOriginChoice` de la app), lo guarda y
  reevalúa: con el id el repo puede resultar el mismo, renombrado ⇒ nada que resolver; si el GET falla, por
  nombre. Adopta con reseteo y hace el pull best-effort (`--no-pull` lo omite). `noteflow logout` cancela
  (no borra `syncOrigin`, igual que la app); «usar solo lo remoto» solo lo hace la app (el CLI no archiva).
  `noteflow origin [--json]` y `status --json` (`github.origin`) enseñan el estado **sin** adoptar nada.
  Tests e2e: `tests/cli/originGate.test.ts`.
- **En Windows** `origin merge` / `login --merge` escriben el origen en el `settings.json` compartido, así
  que resuelven **también** la elección pendiente de la app. El CLI no resetea el `sync-state.json` de la
  app: ese estado va estampado con su repo (`githubRemote`) y, si no coincide con la conexión viva,
  `ensureStateOfConnection` lo vacía antes de drenar nada (`.agents/context/sync/origin.md` § "El estado es de
  un repo"). Las bases no
  necesitan nada: el almacén compartido va por repo, y la adopción con reseteo del CLI vacía el del repo
  nuevo y su `cli-github-state.json` (que también va por `owner`/`repo`).

## `lastSync` en el CLI

Obedece al mismo invariante que la regla de borrado del pull de la app («ausente del remoto +
`updated <= lastSync` ⇒ borrada»): `lastSync` solo avanza cuando el repo tiene **todo** lo que hay en disco
(`nextGithubLastSync`/`writeGithubLastSync`).

- `login` **no** escribe `lastSync` (re-login al mismo repo conserva el estado previo; otro repo empieza
  limpio) y hace un primer `pull` automático (salvo `--no-pull` o Cloud activo en el CLI).
- **Todo** `pull` de GitHub (`pull`, su alias `update`, `--force` y el de tras el login) lo escribe solo si
  no quedan **notas aún no subidas** (`localOnlyNoteDirs`: sin `note.md` en el remoto, aunque tenga
  secciones; cuenta sobre `listSyncedNoteDirs`, así que no incluye las notas `localOnly: true`, concepto
  distinto pese al nombre). Si quedan, conserva el valor previo y avisa con un texto neutro (nuevas aquí o
  borradas en otro dispositivo): el pull del CLI no aplica borrados.
- `push` (y `migrate`, que lo llama) lo escribe solo si **ningún** fichero falló al subir (un `note.md`
  fallido es una nota que el repo no tiene).
- El valor escrito es la hora **de inicio** del comando (`startedAt`, tomada antes de leer el disco, como
  `githubSync.ts`): una nota escrita mientras corre queda con `updated > lastSync`.
- La escritura **relee** `settings.json` justo antes de guardar y solo parchea `lastSync` sobre la conexión
  actual (`githubSyncWithLastSync`): si `githubSync` desapareció o apunta a otro owner/repo (la app
  desconectó o reconectó mientras corría el comando), **no escribe nada**. Motivo: reescribir la foto leída
  al empezar deshacía ese cambio (incluido el token `safe:` en Windows).
- El push automático por comando (`syncPushNoteFiles`) **no** toca `lastSync`.

## Subida condicionada

Espejo de la app. Las escrituras de cada comando y `noteflow push` suben fichero a fichero con la
comprobación de tres vías de la app (`planConditionalUpsert`: base = la del almacén compartido; remoto = el
sha de GitHub ahora; local = el del disco). Base desconocida y un fichero distinto en GitHub = conflicto
(nada dice que este disco tuviera esa versión). Los JSON de raíz van por `githubSendMetadata` (fusiona, sube
condicionado y, si GitHub se movió, vuelve a fusionar, hasta 3 rondas). Nunca un PUT idéntico (commits
vacíos). Las escrituras de los comandos suben **solo** los ficheros que el comando escribió y, si GitHub se
movió, rehacen la operación sobre la versión de allí. Con `cloudSync.enabled` en el `settings.json` (la app
usa Cloud) GitHub es espejo y todo es incondicional (`pushUnconditionally`), como en la app.

## Fusión de una carpeta cambiada en los dos lados

`githubResolveConflictDir` → `githubMergeConflictDir` → `planGithubDirMerge`, espejo puro de
`electron/githubMerge.ts` sobre el `planThreeWayDir` del CLI. Paridad con la app:
`tests/cli/githubMerge.test.ts` (también e2e contra un GitHub simulado).

- Secciones por ítems (`mergeSectionText`), `note.md` por campos (`mergeAnchorTexts`), `agent.md` por
  bloques (`mergeAgentDoc`), los tres generados desde `electron/`, con el texto de la base del almacén o
  pedido por sha a `GET /repos/{o}/{r}/git/blobs/{sha}` y verificado (si no lo hay → dos vías). Las marcas
  ⚠️ nombran `os.hostname() + " (CLI)"`.
- Escribe el resultado bajo el lock de la nota, toma los shas remotos como base y sube lo que acaba
  distinto de GitHub (secciones antes que el `note.md`); un fichero remoto que la fusión dejó borrado aquí se
  borra condicionado, solo si el `note.md` fusionado subió.
- Un `.md` de GitHub sin base que no lista ningún `note.md` (el push a medias de otro dispositivo) se deja
  fuera: ni se baja ni recibe base.
- Una sección borrada en GitHub y editada aquí no va a una copia: se conserva y se vuelve a listar
  (`.agents/context/sync.md` § "La edición gana al borrado").
- **Copia de la carpeta entera** (`preserveConflictCopy`: escribe la remota encima y guarda la local como
  nota nueva) solo donde no se fusiona: nota cifrada, `note.md` ilegible o ausente en un lado, un fichero
  local ilegible o una fusión que lanza. Solo la crea este camino de `noteflow push` (las escrituras de los
  comandos rehacen su cambio sobre GitHub, no copian), y la sube al momento.
- El `noteflow pull` de GitHub **nunca** crea copia: si una carpeta no se puede fusionar, aplica la regla
  histórica por el `updated:` del `note.md`, salvo una nota cifrada aquí que aún no ha subido (su `note.md`
  no es su base), que deja como está: la subida de la app gana (`.agents/context/sync.md` § "La edición
  gana al borrado", regla 7).

## `noteflow pull` decide fichero a fichero

`planGithubPullDir`, puro. Tests: `tests/cli/githubMerge.test.ts` § "noteflow pull: file by file against the
bases".

- **`merge`** si algún fichero cambió en GitHub desde su base y no es ya ese blob aquí, o difiere en los dos
  lados sin base → `githubPullMergeDir` = la fusión de § "Fusión de una carpeta cambiada en los dos lados"
  sin subir nada (baja solo lo que no es idéntico aquí; un fichero que no se puede bajar → error de esa
  nota, nada escrito; avisa de que hace falta `noteflow push`).
- **`identical`** → nada (no cuenta como `skipped`).
- **`local-ahead`** (el `note.md` tiene base y nada se movió en GitHub) → `skipped`, lo sube el `push`.
- **`unknown`** (sin base del ancla: primera conexión al repo, o `cloudSync.enabled`) → la regla histórica
  LWW por el `updated:` del `note.md`. `--force` pisa todo.
- Una sección remota que ningún `note.md` lista nunca se baja ni recibe base (baja cuando llega su
  `note.md`).
- Bases tras el pull: cada blob del tree solo donde el fichero local ya es ese blob (`nextPulledBases`), los
  shas remotos en las carpetas fusionadas, y una nota borrada en GitHub que sigue aquí conserva las suyas.
- El pull **no aplica borrados** remotos (avisa). Sí retoma los borrados que dejó a medias un
  `noteflow delete` de este equipo (`drainGithubDeletes`) y, antes del bucle de carpetas, la reparación única
  de ficheros vaciados (`repairEmptiedFiles`).

## `noteflow push`

- Sube todo lo local, salvo los ficheros que otro comando vivo de este equipo está enviando
  (`sayInFlightElsewhere`).
- Las carpetas con una sección borrada aquí cuyo borrado GitHub no ha confirmado van como escritura de la
  nota, **el borrado primero** (`foldersAwaitingDeletes` → `pushNoteFoldersAsWrites`).
- Borra en GitHub las secciones **retiradas** aquí (`planGithubPushDeletions`: tenía base, ya no está, la
  carpeta sigue y el `note.md` de la base la listaba y el local no; condicionado a su base).
- Retoma los borrados apuntados (`drainGithubDeletes`: una nota entera, todo o nada y solo si GitHub tiene
  exactamente lo que quedaba por borrar; si allí cambió o volvió, se suelta y lo dice: `noteflow pull` la
  trae de vuelta).
- Un fichero borrado allí y sin cambios aquí no se sube (`goneThere`: el borrado de otro se respeta); una
  nota borrada allí con algún fichero cambiado aquí vuelve entera (`noteGone`).
- Una nota borrada aquí por otro medio (la app, a mano) nunca se borra en GitHub desde el `push`.
- El resumen `Done: N pushed` cuenta solo lo que un PUT o un borrado envió; lo que GitHub ya tenía igual
  (`identical`, sin PUT) sale aparte como `already on GitHub`. Cloud no lo necesita: filtra antes por la
  base (`unchanged since the last sync`).

## Borrados desde comandos

`noteflow delete` apunta el borrado en `cli-github-state.json` → `pendingDirDeletes` (`{ruta: blob}` de lo
que va a borrar) **antes** de borrar la carpeta, y no borra nada en GitHub si algún fichero de la nota
cambió allí desde su base (`remoteDirChangesSinceBase`; el siguiente `pull` la vuelve a bajar). La app de
este equipo lee esa entrada y no vuelve a bajar la carpeta mientras GitHub siga en esas versiones
(`.agents/context/sync.md` § "Coordinación de la app y el CLI en el mismo equipo"). `noteflow section delete`
no borra una sección cambiada en GitHub. Un borrado que falla (red) queda en `pendingDeletes`/
`pendingDirDeletes` para el siguiente `push`/`pull`.

## Metadatos en `noteflow pull`

`METADATA_FILES`; el `push` los sube todos. Con base igual al sha del tree → no se toca (si difiere de la
base, lo apunta para el `push`); si no, `planGithubMetadataPull` (el de la app, paridad en
`tests/electron/githubMetadata.test.ts`; reglas en `.agents/context/sync.md` § "Metadatos de raíz con
base"). Backups en `<dir de ajustes del CLI>/github-metadata-backups/<ISO>/`. El pull no sube nada: si lo
local queda distinto, avisa de que hace falta `noteflow push`. Los comandos `group …`/`folder …` sí suben
al momento (`syncMetadataWrite`), bajo el lock del fichero.
