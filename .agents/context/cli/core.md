# CLI companion (`cli/noteflow.js`)

- [Qué es y cómo se direcciona](#qué-es-y-cómo-se-direcciona)
- [Resolución de secciones](#resolución-de-secciones)
- [Resolución de notas por título](#resolución-de-notas-por-título)
- [Frontmatter: lector/escritor de escalares YAML y claves conservadas](#frontmatter-lectorescritor-de-escalares-yaml-y-claves-conservadas)
- [Escrituras del CLI: NoteWrite](#escrituras-del-cli-notewrite)
- [Grupos, carpetas y `--json` con sync](#grupos-carpetas-y---json-con-sync)
- [Superficie de comandos](#superficie-de-comandos)
- [`noteflow history`](#noteflow-history)
- [Versionado, skill y uso por agentes](#versionado-skill-y-uso-por-agentes)
- [Salida del proceso y prompts](#salida-del-proceso-y-prompts)
- [Escrituras estrictas: nada de fallos silenciosos](#escrituras-estrictas-nada-de-fallos-silenciosos)
- [Shims de Windows](#shims-de-windows)

Otros ficheros del CLI: logins, conexión desde la app e instalación de la skill en
`.agents/context/cli/auth-install.md`; `noteflow task` en `.agents/context/agent-tasks/cli-task.md`;
`noteflow run` en `.agents/context/agent-tasks/cli-run.md`; el cliente de NoteFlow Cloud en
`.agents/context/cloud/cli.md`.

## Qué es y cómo se direcciona

Node.js standalone (sin dependencias de Electron) que opera directamente sobre los `.md` del dir de notas.
La lista de comandos y sus flags es `COMMAND_FLAGS`; el detalle de cada uno, `noteflow help <comando>`
(`cmdHelp`). Con sesión de Cloud activa, `push`/`pull`/`status` y el sync automático van a Cloud en vez de
a GitHub (`.agents/context/cloud/cli.md` § "Cliente CLI (headless)").

Todo se direcciona **por nombre** (título de nota + nombre de sección), no por id. Ni los títulos ni los
nombres de sección son únicos: una nota repetida se distingue por su nombre de carpeta (`<slug>-<id>`) o
su id; una sección repetida, por un sufijo 1-based `#n` (`Tasks#2`).

## Resolución de secciones

- **Una sola regla para todos los comandos** (`matchSectionOrNull`): nombre exacto sin distinguir
  mayúsculas + `#n`. Varios homónimos sin `#n` fallan en vez de adivinar.
- **La coincidencia laxa es solo de lectura.** `looseSectionMatches` (subcadena y, si no hay ninguna,
  `fuzzySectionMatches`) es opt-in con `{ loose: true }` y solo la usan `read`, `path` y `get --section`; gana si el
  candidato es único y avisa por stderr para no ensuciar el stdout verbatim. Los comandos que escriben o
  destruyen nunca la usan. Motivo: `set <nota> EN` sobrescribió `Comentario` porque
  `"comentario".includes("en")`.
- **`set` y `add --section` son estrictos:** sin match exacto fallan (exit 1, nada escrito;
  `failUnknownSection`) con `Did you mean "…"?` + `Existing: …`. Motivo: un typo (`Improvement` por
  `Improvements`) creaba secciones basura. Las sugerencias (`sectionSuggestions`: candidatos laxos y luego
  parecidos por `editDistance`) solo se sugieren, nunca se usan.
- **`--create`** crea lo que falte (en `add`, la nota de `--title` y/o la sección; en `set`, solo la
  sección: la nota tiene que existir) y avisa por stderr si había secciones parecidas
  (`similarSectionsNote`). `section add` siempre crea (admite homónimos). `section rename`/`delete` fallan
  sin match exacto y nunca actúan sobre el candidato.
- **Rama aparte del default de `add`.** Sin `--section`, `add` va por exacto-o-crear sin `--create`, sin
  aviso de parecidas (sería ruido en cada append a la nota diaria) y sin parseo de `#n`. No unificar las
  dos ramas. Sin `--section` escribe en la única sección de la nota, si no en la llamada `Note` o `Nota`
  (la app en español llama `Nota` a la primera sección; `defaultAddSection`) y solo si no hay ninguna crea
  `Note`.
- **Errores en JSON.** Con `--json`, **todo** fallo deja un único documento en stdout: el de sección
  inexistente (escritura o lectura) es `{ error, code: "section_not_found", note, section, sections,
  suggestions }`; con `note_not_found`, `note_ambiguous` (`matches` con `dirname`), `section_ambiguous`,
  `note_encrypted` y los de `task`/`run`, son la vía de autocorrección de un agente. El resto lo cubre la
  red del handler final (`{ error, code: "error" }`, solo si el comando no imprimió ya JSON). `--dry-run`
  lo reproduce. Tests: `tests/cli/jsonErrors.test.ts`.
- **Modo de las secciones nuevas: modo markdown** (no se escribe `isRawMode`), el mismo default que
  `defaultSections()` de la app y las tools `create_note`/`add_section` del agente. `--raw` fuerza modo
  texto; `--markdown` y `--rich` (alias histórico, se mantiene) son el default explícito. Las secciones
  existentes nunca cambian de modo. `migrate` (v1→v2) crea la `Note` en modo markdown, como
  `parseLegacyNoteRaw` del escritorio.

## Resolución de notas por título

`matchNotesByTitle` (pura; `findNoteByTitle` la aplica a `loadAllNotes()`), en este orden: (1) todas las
notas con título exacto (sin distinguir mayúsculas); (2) la nota cuyo nombre de carpeta (con o sin `/`
final) o `id` es la consulta; (3) las que la contienen. Varias coincidencias, parciales o del mismo
título, son siempre `Multiple matches — be more specific:` (`failIfAmbiguousNote`, exit 1, nada escrito),
que lista `título [archived]  (dirname/)` y dice que se pase el nombre de carpeta. **Nunca se elige una.**
Todos los comandos pasan por `resolveNote`; `add --title` usa `findNoteByTitle` + `failIfAmbiguousNote`
porque con `--create` cero coincidencias no es error.

- **El título exacto va antes que el nombre de carpeta**, sin excepciones: una nota titulada igual que el
  `dirname` de otra la tapa, y esa otra sigue alcanzable por su título o su id.
- **Las archivadas cuentan** para la ambigüedad y se resuelven como cualquiera: `archive` es un toggle y
  hay que poder desarchivarlas. Las **cifradas** quedan fuera (`readNoteFolder` las descarta); nombrarlas
  da «is password-protected» (`failEncryptedNote`, `code: "note_encrypted"`) y `add --title … --create` no
  crea otra con su título.
- **La nota diaria nunca falla por ambigua:** `findTodayNote` toma la más reciente por `updated:`.
- **`new` y `rename` permiten el duplicado y avisan** por stderr (`duplicateTitleNote`). `add --title X
  --create` solo crea con cero coincidencias.
- **Nota inexistente → sugerencias** (`failUnknownNote` → `noteSuggestions`, hasta 3, mismo criterio que
  las secciones). Con `--json`, `{ error, code: "note_not_found", note, suggestions }` en stdout (usa el
  global `jsonMode`, así vale para todo comando con `--json`).

Tests: `tests/cli/noteResolution.test.ts`.

## Frontmatter: lector/escritor de escalares YAML y claves conservadas

- **`q()` y `unquote()` son inversos exactos** y coinciden con js-yaml de la app (el CLI no usa js-yaml).
  `unquote` deshace todos los escapes de comillas dobles que js-yaml puede emitir, `''` en comillas
  simples, ignora un comentario tras la comilla de cierre y deja tal cual lo que no entiende. `q()` escapa
  también los caracteres de control y separadores de línea: un salto crudo rompe el lector por líneas y
  js-yaml rechaza los demás. Si se rompe la inversión, cada lectura+escritura duplica las barras de un
  título con `"` o `\` y la nota deja de encontrarse por su título (las ya corrompidas no se pueden
  reparar). Los espejos textuales de la fusión de anclas (`yamlScalarValue`, `fmStringList`,
  `sectionItemFile`) usan el mismo `unquote`. `tags` se lee también en lista de bloque (como la escribe
  js-yaml) y la lista en flujo se parte por las comas fuera de comillas. Tests:
  `tests/cli/yamlScalarRoundTrip.test.ts`.
- **Toda escritura regenera `note.md` entero** con `serializeNoteMd` desde lo que leyó `parseNoteYaml`:
  una clave que el lector lee y el escritor no emite se destruye en silencio (pasó con `expiresAt`, que
  volvía permanente una nota temporal, y con el `pinned` heredado). Se escriben `expiresAt` y `favorited`
  si `favorited ?? pinned`. `encryption` no aplica (el CLI no toca notas cifradas). **No hay conservación
  genérica de claves desconocidas**, a propósito: la app tampoco la tiene y el test de paridad obliga a
  añadir cada clave nueva en los tres espejos (`.agents/context/note-format.md`). Tests:
  `tests/cli/frontmatterPreservation.test.ts`.
- **`updated` por sección.** `serializeNoteMd` lo escribe tras `created`. Lo estampa `editSection` solo si
  el valor cambia (`set`, `add` a sección existente, `section rename`, `history --restore`); las secciones
  nuevas nacen con `updated` = `created`. `touch` estampa con su mtime las secciones cuyo `.md` es más de
  2 s más reciente que `note.md` (`sectionsEditedOutside`). El hash del ancla (`anchorWithoutUpdated`)
  ignora estos sellos, como la app. Reglas en `.agents/context/note-format.md` § "Formato de archivos de
  nota" (`updated` por sección). Tests: `tests/cli/sectionUpdated.test.ts`, `tests/cli/cloudThreeWay.test.ts`.

## Escrituras del CLI: NoteWrite

Sección "What a command wrote" de `cli/noteflow.js`. Un **NoteWrite** es lo que **un** comando cambió en
**una** carpeta de nota. **Solo sube eso**: ni la carpeta entera ni lo que el disco tenga de otro (un
guardado de la app aún en su debounce). Motivo: si un comando sube más de lo que tocó, la app y el CLI se
pisan las bases. El modelo de bases y la coordinación app ↔ CLI están en `.agents/context/sync.md`
§ "Coordinación de la app y el CLI en el mismo equipo".

### Lectura

`snapNote`, bajo el lock de la nota: los textos de la carpeta y **las bases de las que vienen** (leídas
del almacén compartido antes que los textos, y repetido mientras se muevan). La base viaja con el texto:
nada lee una base en otro sitio (una que otro proceso movió entretanto es más nueva que el texto). Si el
almacén no se puede leer, el comando no sube nada (`Sync postponed: … — run 'noteflow push' to retry`).

### Disco

- `noteTransaction` (todo comando que no es `task`; `task` usa `applyAgentWrite`) relee bajo el lock,
  aplica el cambio y escribe **solo las secciones que cambian**, más `note.md` con el `updated` nuevo
  (salvo `keepStamps`: un `touch` sin nada editado sobre un guardado ya subido no lo cambia) y `agent.md`
  si sus huérfanos lo piden.
- `landNoteTexts` escribe `note.md` **primero** (quien lea entre medias ve el `updated` nuevo con el texto
  viejo, nunca al revés), de forma atómica, y **no toca ni borra los `.md` que no son de la nota**.
- `journalNoteWrite` apunta antes los ficheros como pendientes (Cloud: `cliCloud.pendingUpserts`; GitHub:
  `cli-github-state.json` → `pendingUpserts`) y crea la marca `<agent-locks>/<carpeta>.<token>.sending`,
  que la app y los demás comandos respetan.
- `withPendingFiles` añade lo que un comando anterior no pudo subir de esa nota (no lo que otro comando
  vivo está enviando: es suyo) y los borrados de sección que el remoto aún no confirmó (borrar primero,
  `note.md` después).

### Subida

`takeToRemote`, fichero a fichero y siempre condicionada a la versión de la que salió:

1. Si nada de lo que juzga el comando se movió allí (`note.md`, la línea de su tarea), sube lo escrito en
   `uploadOrder`: secciones, `agent.md`, `note.md` al final (en un claim, el bloque antes que la línea).
2. Si algo se movió, lee la nota allí y **rehace el cambio** sobre esa versión (`planNoteWrite`): la
   operación de la tarea con sus precondiciones (`redoNoteWrite`), ítem a ítem para un texto
   (`patchNoteText`) y campo a campo para `note.md` (`anchorChange`); lo sube sobre ella, hasta
   `WRITE_ATTEMPTS` con espera creciente y aleatoria (`writeRetryMs`) para que varios agentes sobre una
   nota se turnen.
   - Una sección que otro proceso de este equipo ya subió en una versión que lleva este cambio no se
     vuelve a subir (`upFromHere`): una línea añadida y cambiada entretanto por el otro iría dos veces.
     *Límite conocido:* si esa versión la escribió el pull de GitHub de una nota no fusionable (remoto
     entero y lo local a una copia de conflicto), el cambio del comando queda solo en la copia; no se pierde.
   - El `note.md` que sube deja listada una sección que el remoto ya no lista si una edición le ganó al
     borrado y su fichero **está vivo allí** (`liveSectionsThere`, la regla de `keepAliveSections`).
     **Nunca lista una sección cuyo fichero aún no subió** (la app sube las secciones antes que `note.md`).
   - Una tarea cuyo id ya no está allí, o cuyo estado allí no deja hacer el comando, no se sube: el
     comando falla y deshace aquí lo suyo (`rejected`). Una nota cifrada allí no recibe nada en claro.
     Una nota borrada allí vuelve entera si aquí cambió (`restoreDeletedNote`); si aquí también se
     borró, se limpian sus pendientes y lo dice.
3. Un borrado de sección que no se puede hacer deja el `note.md` esperando.

**Lo que ya subió entero no se deshace ni da error** (`doneWhole`), salvo un claim:
`.agents/context/agent-tasks/cli-task.md` § "La línea y el bloque, una sola operación".

### Asentar el disco

`settleNoteWrite`, bajo el lock, desde lo que el disco tiene **entonces**:

- Cada fichero subido pasa a ser `merge(base, disco, subido)` y su base, la versión subida, solo si el
  disco aún la tiene. Lo que el disco tenga de más es de la app y no se sube desde aquí. Si el disco sigue
  en la base sobre la que se subió, toma lo subido tal cual (`settledOverText`: un `start` repetido no
  deshace un `finish` pendiente).
- Una sección que subió como el cambio del comando rehecho limpio sobre el remoto (`patched`) se asienta
  con `settledPatchText`: el ancestro es **ese mismo cambio hecho sobre la versión de la que desciende el
  disco**, no una base. Motivo: desde una base, el cambio del comando estaría en los dos lados en sitios
  distintos (un movimiento, un bloque ⚠️ que la app ya resolvió sin subir) y la fusión deshacía lo de la
  app (caso fijo `cli-settle-over-an-app-move` del arnés). Solo si lo que otros pusieron allí, aplicado a
  ese ancestro, da justo lo subido; si no, la regla general.
- Resto de la carpeta: un fichero sin cambios aquí toma el del remoto; uno que `note.md` lista y falta,
  baja; uno con cambios no se toca. Un cierre de tarea rehecho sobre otra escritura rehace también lo que
  ya había subido: la línea y el bloque nunca discrepan.
- Un `agent.md` fusionado toma los estados de las líneas de las secciones que **este** asentamiento acaba
  de asentar (`agentDocWithLineStates`), no de todo el disco. Motivo: una línea vieja de la app, tomada
  como cambio del disco, dejaba pendiente un estado viejo que un `pull` posterior subía encima del bueno.

### Mensajes

`syncedLine` y compañía; la skill dice qué hacer con cada uno. `Synced to …` **solo si no queda nada
pendiente** de esa nota. Los demás distinguen: ficheros en camino desde otro comando de este equipo
(`still on its way from another noteflow command`), borrados aquí entretanto, fallo con pendiente (`Sync
failed … — run 'noteflow push' to retry`), intentos agotados (`not uploaded: they keep changing on
GitHub` / `a newer version is on NoteFlow Cloud`) y nota borrada allí (`uploaded again, whole`) o en los
dos lados (`nothing left to upload`).

Tests: `tests/sync/cliWrites.test.ts`, `tests/sync/cliWritesConcurrent.test.ts`,
`tests/sync/taskRestartWhileClosing.test.ts`, `tests/sync/cliProcesses.test.ts` (procesos reales a la vez
contra un servidor local).

## Grupos, carpetas y `--json` con sync

- **`--json` no salta el sync.** `new`/`add`/`set --json` sincronizan como sin `--json`: stdout lleva solo
  el documento JSON y las líneas de sync van a stderr (`out()` con `jsonMode`). Los `return` tras
  `jsonOut` solo valen para `--dry-run` o «sin cambios».
- **`group create/delete` y `folder create/rename/delete` suben al momento** lo que escriben
  (`syncMetadataWrite`, los dos backends): leen, cambian y escriben bajo el lock de cada fichero
  (`withMetadataFiles`; ocupado → exit 1 sin escribir), de forma atómica, y suben condicionado a la base,
  fusionando a tres vías si el remoto se movió (GitHub: `githubSendMetadata`, con reintentos). Si no
  pueden subir, queda pendiente con su mensaje. **Nunca «Synced» sin haber subido.** Tests:
  `tests/cli/cloudThreeWayPull.test.ts`, `tests/cli/metadataWrites.test.ts`,
  `tests/sync/metadataSync.test.ts`.

## Superficie de comandos

- **Comando desconocido** (`unknownCommandError`): `Did you mean '…'?` + `Run 'noteflow help'…`, por
  stderr, exit 1, **antes** de validar flags. `noteflow` sin argumentos muestra la ayuda.
- **`<comando> [sub] --help`** (o `-h`, salvo como valor de un flag) imprime su ayuda y no ejecuta nada
  (`helpRequested`); `help <tema>` desconocido → exit 1 con el más parecido; un comando sin página propia →
  la ayuda general.
- **`sections` = `section list`** (`cmdSections`), con `--json`: mismos nombres de campo que
  `get`/`read`/`path --json` y que `note.md`.
- **Aviso de app abierta** (`warnIfDesktopRunning`): solo si el dir de notas del CLI es el por defecto
  (`desktopAppSharesNotesDir`). Motivo: la app instalada siempre usa el por defecto, así que con un
  override (tests, scripts) el aviso era falso; una app lanzada a mano con el mismo override no se detecta
  (la lista de procesos no enseña su entorno). `NOTEFLOW_NO_APP_CHECK` lo silencia. Sale **una vez al día
  como mucho** (`desktopWarningDue`, fecha en `cli-desktop-warning.json` del dir de ajustes): solo afecta a
  la app v2.1.0 o anterior y el CLI no ve la versión de la app en marcha, así que repetirlo en cada
  comando `group`/`folder` era ruido.

Tests: `tests/cli/commandSurface.test.ts`.

## `noteflow history`

Solo NoteFlow Cloud (`cmdHistory`): lista las versiones de una sección que guarda el servidor
(`.agents/context/cloud/versions.md`; la captura previa en § "Captura antes de restaurar"), de la más reciente (1) a la más antigua;
`--show n` la imprime verbatim; `--restore n` la restaura. La sección va por nombre exacto (como `set`).

- **Antes de restaurar se captura el contenido actual:** si la fila viva difiere del disco o hay
  pendientes, primero sube (condicionado) y recomprueba; luego `POST rpc/cloud_snapshot_file`; relee y
  exige que el fichero siga igual; solo entonces escribe y sube como una edición normal.
- **Si la captura falla, no restaura** (exit 1 y el motivo) salvo `--force`. `--dry-run` no hace ningún
  POST. `--json` de `--restore` lleva `snapshot: true | false | "skipped"`.
- Las versiones vacías son marcas de borrado: se listan (`deleted`), no se muestran ni se restauran.
- **Los índices se desplazan** cuando Cloud guarda una versión nueva (también al restaurar): no hay
  restaurar por id, y la skill pide comprobar con `--show` justo antes de `--restore`.
- Notas con contraseña o `localOnly` → error explicativo; sin sesión → manda a `noteflow cloud login`.

Tests: `tests/cli/cloudHistory.test.ts`.

## Versionado, skill y uso por agentes

### Versión del CLI y de su skill

Regla y motivo en `.agents/rules/cli.md` § "Versión". **Independiente de la versión del escritorio**
(`package.json`): el CLI tiene canal propio
(`self-update` baja `noteflow.js` de `main` sin release de la app y refresca la skill instalada) y compara
el fichero entero, no la versión.

### Criterio de la skill

La lee un agente cualquiera en el equipo de un usuario final, sin el repo ni `.agents/` (la app y el
instalador la copian a los dirs de skills: `.agents/context/cli/auth-install.md`). Recoge **solo lo que el
CLI no avisa por sí solo**: fallos silenciosos (sync con exit 0, `set` reemplaza, truncado de
`noteflow.cmd`, `touch` obligatorio tras editar con `path`, `.md` sueltos que el sync sube, app abierta
pisando grupos/carpetas, `--force`…), modelo mental, chuleta de una línea por comando, checklist y
protocolos de sync. Lo que el CLI ya bloquea con un error autocorregible se resume en «lee el error», y el
detalle que no es un riesgo va a `cmdHelp`. Motivo: las pruebas con modelos pequeños mostraron que fallan
por olvidar reglas enterradas en un fichero largo. Antes de quitar un aviso, rastrea con `git log -S` por
qué se añadió. Presupuesto: ≤ 500 líneas y ≤ 40.000 bytes
(`.agents/rules/cli.md` § "La skill se distribuye").

### Comandos pensados para agentes

`read` imprime contenido raw apto para pipe (`get` es para humanos); `set` sobrescribe una sección (`add`
añade al final). Como no hay find-replace, la edición parcial va sin round-trip: `path` da la ruta del
`.md` de una sección y el agente lo edita con sus herramientas; **`touch` cierra el ciclo**: relee bajo el
lock, da a las secciones editadas a mano su `updated`, bumpea el de `note.md` (salvo `keepStamps`) y sube
las secciones editadas y lo que difiera de su última versión sincronizada, no un guardado que la app esté
a punto de subir ella misma (`desktopPendingOps`). No borra los `.md` sueltos.

## Salida del proceso y prompts

### Nunca `process.exit()`

En Windows (visto con Node 24) un `process.exit()` con un socket keep-alive de `fetch`/`https` abierto
aborta a veces con la aserción de libuv `!(handle->flags & UV_HANDLE_CLOSING)` y exit **127** en vez de 1.
Todo error pasa por `exit(code)`: fija `process.exitCode` y lanza un `CliExit` que sube hasta el handler
de `main()`, y Node sale solo al vaciarse el event loop.

- `exit()` no retorna; **un `try/catch` que lo envuelva se lo traga**: mantén `exit()` fuera de bloques
  `try`.
- Un comando que otro invoca como paso best-effort lanza `Error` en vez de llamar a `exit()` (el handler
  lo convierte en `Error: …` + exit 1): así `cmdPull` puede ir tras `login` y un fallo del pull no parece un
  login fallido (el llamador captura y re-lanza solo los `CliExit`).
- Dos redes en el handler de `main()`: tras un error, `setTimeout(process.exit, 3000).unref()` por si un
  handle suelto mantiene vivo el loop (en Windows, un pipe de stdin que el padre deja abierto tras un
  prompt); y un `beforeExit` que, si el loop se vacía con `main()` pendiente, sale con error en vez del
  exit 0 silencioso.

### Prompts interactivos

Todos (`promptLine`, `promptHidden`, `confirm`) pasan por `readPromptLine()`, que devuelve **`null` si
stdin está cerrado** (EOF de un pipe, Ctrl+D, Ctrl+C): `rl.question()` nunca llama a su callback en EOF y
la promesa quedaba colgada con exit 0. `promptUntil()` re-pregunta ante vacío o formato inválido; lo usa
`cloud login` para email y código OTP (6–10 dígitos, la longitud la fija GoTrue; solo un código bien
formado gasta un `/verify`). `confirm()` con stdin cerrado = «N» + aviso de `--yes`. Readline es **uno
por prompt**: con stdin por pipe, lo que ya leyó un prompt se pierde al cerrarlo, así que el CLI no
soporta responder a varios prompts por pipe (para scripts: `--yes`, `NOTEFLOW_CLOUD_PASSPHRASE`).

## Escrituras estrictas: nada de fallos silenciosos

Un caso que «sale bien» con un resultado equivocado se arregla **en el CLI** (error con exit 1 antes de
escribir), no con un aviso en la skill. Decisión: `.agents/decisions/cli-strict-writes.md`.

- **`login owner/repo`:** `parseRepoSpec` valida antes de pedir el device code (también con `--no-wait` y
  `--finish`). Tras `GET /user`, un owner distinto de `user.login` → exit 1 antes de `ensureRepo` y de
  `writeSettings` (`loginOwnerError`): el CLI solo sincroniza repos de su propia cuenta. Para conectar un
  repo **existente** (el de la app) se pasa `owner/repo`: con solo el nombre, autorizar con otra cuenta
  crearía `<otra>/<repo>` con exit 0. Tests: `tests/cli/loginRepoSpec.test.ts`.
- **`ensureRepo` solo crea ante un 404**; red, 401 o 5xx hacen fallar el login.
- **`add --title`** resuelve como `resolveNote`, también con `--create`.
- **`add --group/--folder` inexistente** → exit 1 antes de escribir, también con `--dry-run`
  (`resolveGroupPlacement`, compartida con `new`). Nota y grupo se resuelven **antes** de leer el
  contenido. Cambiar de grupo sin `--folder` limpia `note.folder` (como `move`).
- **Flags por comando** (`COMMAND_FLAGS` + `unsupportedFlagError`, en `main()` tras `parseFlags`): un flag
  conocido que el comando no lee → exit 1 sin ejecutar nada (`delete X --yes --dry-run` borraba de
  verdad). Global solo `--yes`. `--json` solo en los comandos que emiten JSON (`login` solo con
  `--no-wait`, `loginFlagsError`). **Al añadir un flag a un comando, añádelo a la tabla** o se rechazará;
  los subcomandos desconocidos no se validan aquí (sale su error de uso).
- **Entradas de `add`/`set`:** una sola fuente de contenido (texto, `--text`, `--file`, `--stdin`; dos →
  exit 1, `contentSourceError`). Sin fuente y con stdin que no es terminal, se lee solo si llega algo en
  2 s (`IMPLICIT_STDIN_WAIT_MS`): el shell de un agente deja stdin abierto y mudo y `add` se colgaba.
  `--stdin` explícito espera lo que haga falta. `--tag` es repetible (`REPEATABLE_FLAGS`).
- **`group create --color`** acepta el nombre exacto de la paleta o un hex `#rgb`/`#rrggbb`; otro valor →
  exit 1 con la lista (`parseGroupColor`).
- **`--file`/`--stdin` en UTF-16** (`decodeInputBuffer`): con BOM se decodifica (lo escribe el `>` de
  PowerShell 5.1); sin BOM pero con muchos NUL (`looksLikeUtf16`) → exit 1 sugiriendo `--stdin` por
  tubería u `Out-File -Encoding utf8`. Tests: `tests/cli/strictWrites.test.ts`.
- **`run --dry-run --json`** da `{ error, code }` en stdout en **todo** fallo, también los de uso
  (`code: "usage"`) y los de un helper compartido (`run_failed`, red en `main()`).

## Shims de Windows

`cli/noteflow.cmd` y `cli/noteflow.ps1`. PowerShell prefiere el `.ps1` sobre el `.cmd`, y el `.ps1` carga
con dos rarezas de PS 5.1:

1. **Tubería:** PowerShell se queda con stdin y node vería EOF. El shim lanza node con `ProcessStartInfo`
   y le escribe `$input` como **bytes UTF-8** (`$input | & node` convierte los no-ASCII en `?`); redirige
   también stdout/stderr y reemite stdout por el pipeline de PS (con un handle heredado, `$x = … |
   noteflow …` y `> out.json` saldrían vacíos; el stderr de esa rama va a consola).
2. **Codepage OEM:** PS 5.1 decodifica la salida del hijo con la codepage OEM (`Consideración` →
   `Consideraci├│n`); el shim fija `[Console]::OutputEncoding` a UTF-8 durante la llamada y la restaura.
   `--json` ya era inmune (escapa a `\uXXXX`).

El `.cmd` **corta un argumento en su primer salto de línea**: por eso `noteflow run` no lanza agentes a
través de shims (`.agents/context/agent-tasks/cli-run.md` § "Windows y los shims") y la skill avisa del
truncado. `self-update` descarga `noteflow.js` pero **no** los shims, que siguen viejos hasta actualizar
la app; `resolveSetContent()` detecta «stdin vacío en win32» y explica la salida (`--file`,
`noteflow.cmd` o actualizar).
