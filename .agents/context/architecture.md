# NoteFlow — Arquitectura, IPC y almacenamiento

- [Repositorio y proyectos relacionados](#repositorio-y-proyectos-relacionados)
- [Ficheros con dueño o espejo](#ficheros-con-dueño-o-espejo)
- [Arquitectura IPC (Electron)](#arquitectura-ipc-electron)
- [Canales IPC](#canales-ipc)
- [Modelo de almacenamiento](#modelo-de-almacenamiento)

## Repositorio y proyectos relacionados

- **GitHub:** https://github.com/yagoid/noteflow, rama principal `main`. Versión (`vX.Y.Z`) y licencia, en
  `package.json`.
- **Skills hermanas:** `noteflow-features` (producto, UI, UX, atajos), `noteflow-cli` (lo que el CLI no
  avisa; la referencia completa es `noteflow help <comando>`) y `noteflow-mobile` (app React Native +
  Expo, repo aparte, que comparte el formato de nota y los JSON del dir de notas).
- La estructura de directorios se ve con `git ls-files`; lo que no se ve en ella está en
  § "Ficheros con dueño o espejo".

## Ficheros con dueño o espejo

Ficheros que no se editan por libre: tienen un gemelo que hay que mantener a la par, los genera un
script o tienen una trampa conocida.

### Espejos que hay que cambiar a la vez

- **Formato de nota:** `src/lib/noteUtils.ts`, `electron/noteFormat.ts` y `cli/noteflow.js`
  (`.agents/context/note-format.md`).
- **Tareas para agentes:** `electron/agentTasks.ts` y `src/lib/agentTasks.ts` tienen el **mismo texto**
  (testeado). `electron/agentLock.ts` usa la misma ruta y el mismo formato de lock que el CLI.
- **Dibujo como texto para la IA:** `electron/drawingText.ts` espeja `src/lib/drawing/drawingCollapse.ts`
  (test de paridad).
- **Tour "What's new":** `electron/whatsNewSeen.ts` espeja el saneo de `src/lib/whatsNew.ts`.
- **i18n del main:** `electron/i18n.ts` es un espejo autónomo (tray, notificaciones, diálogos nativos):
  no comparte módulo con `src/i18n/` y resuelve el idioma en cada llamada desde `settings.json`.
- **Feedback:** `electron/feedbackLogic.ts` repite los límites de la migración
  `supabase/migrations/0015_feedback.sql`.
- **`ui-settings.json`:** el saneador de `electron/uiSettings.ts` tiene espejo en el móvil
  (§ "`ui-settings.json` y el espejo del móvil").

### Generados: se editan en su fuente

- `electron/sectionMerge.ts`, `electron/anchorMerge.ts`, `electron/metadataMerge.ts` y
  `electron/baseStore.ts` son puros y **sin imports** porque se copian dentro de `cli/noteflow.js`
  entre marcas `// <generated …>` con `scripts/gen-cli-section-merge.cjs`. Se editan en `electron/` y
  se regenera; `--check` y un test fallan si la copia no coincide.
- `src/lib/drawing/excalidrawFontFaces.ts` lo genera `scripts/gen-excalidraw-font-faces.cjs`.
- `dist-electron/` es la salida compilada de `electron/` y está versionada (regla en `AGENTS.md`).

### Puertas únicas y fuentes de verdad

- `src/lib/drawing/excalidrawAssets.ts` (`loadExcalidraw`) es la única puerta al paquete de Excalidraw.
- `src/lib/tagColors.ts` → `colorChannels`: todo color de grupo o sección se pinta a través de él, sin
  interpolar `var(...)` a mano.
- `src/components/Settings/ShortcutsPanel.tsx` es la fuente de verdad de los atajos.
- `src/components/WhatsNew/whatsNewSlides.ts`: aquí se añaden las diapositivas del tour.
- `src/components/Editor/editorExtensions.ts` define el esquema de TipTap para `Editor.tsx` y para el
  arnés de round-trip: una extensión nueva va aquí para que los dos la vean.
- **Fechas en la UI:** `formatDateStyle(d, 'dayMonth' | 'dayMonthTime' | 'date' | 'dateTime')` de
  `src/i18n/formatDate.ts`, nunca un patrón literal como `'MMM d'`. Motivo: el locale de date-fns solo
  da los nombres de mes; el orden ("Nov 20" / "20 nov") lo da el patrón por idioma de
  `common.dateFormats`.
- `src/i18n/sectionNames.ts`: las secciones que crea la app toman el nombre en el idioma del momento;
  las existentes no se renombran al cambiar de idioma.

### Trampas conocidas

- `cli/noteflow.cmd` trunca los argumentos multilínea. PowerShell prefiere `cli/noteflow.ps1`, que los
  pasa intactos (y Unicode, y stdin en UTF-8); con `ExecutionPolicy Restricted` falla y hay que usar el
  `.cmd` o `RemoteSigned`.
- En Windows el CLI que lanza *Run* corre en la terminal con el `node.exe` del equipo
  (`electron/systemNode.ts`), no con el binario de la app, que no recibe consola.
- `electron/cloudConfig.ts` lleva la anon key de Supabase: es pública por diseño, no es una fuga.
- `PKGBUILD` (Arch) está roto y no tiene soporte (`.agents/context/release.md` § "Artefactos").
- `electron/navigationGuard.ts`: ninguna ventana abre ni navega a contenido remoto; se aplica a todo
  `webContents` (`web-contents-created` en `main.ts`), así que una ventana nueva no necesita nada más.

## Arquitectura IPC (Electron)

El renderer no tiene acceso a Node.js. Toda operación de sistema pasa por IPC:

```
Renderer (React)
  └─ window.noteflow.*         ← expuesto por preload.ts
       └─ ipcRenderer.invoke()/send()/sendSync()
            └─ ipcMain.handle()/on()  ← definido en main.ts
```

Excepción sin IPC: `window.noteflow.setUiZoom(factor)` llama a `webFrame.setZoomFactor` dentro del
propio preload (zoom nativo, `.agents/context/desktop/themes.md` § "UI text size").

## Canales IPC

El código es la fuente de verdad; no hay tabla de canales que mantener.

### Cómo encontrar un canal

- **Handler:** `git grep "ipcMain\.\(handle\|on\)('<canal>'" electron/`. Casi todos están en
  `electron/main.ts`; `electron/confirmWindow.ts` registra los de su propia ventana (`confirm-window:*`).
- **Lo que ve el renderer:** `electron/preload.ts`, el objeto expuesto como `window.noteflow` (busca el
  nombre del canal: cada método es un `invoke`/`send`/`sendSync` o un `on*` que se suscribe a un evento).
- **Tipos:** `src/types/index.ts` (declaración global de `window.noteflow` y de los payloads).
- **Eventos main → renderer:** `git grep "webContents.send('<canal>'" electron/` y los `broadcast*` de
  `main.ts`.
- La lógica de un canal suele vivir en un módulo puro con test (`electron/<área>Logic.ts` o similar) y el
  handler solo hace el IO.

### Cómo añadir uno

Los tres puntos y la recompilación de `dist-electron/`: `.agents/rules/electron.md`.

### `handle`, `on` y `sendSync`

- **`ipcMain.handle` + `invoke`** es lo normal: devuelve una promesa con resultado. Los errores
  esperables se devuelven como `{ok: false, error | code | reason}`, no como excepción.
- **`ipcMain.on` + `send`** para "fire-and-forget": controles de ventana, sticky (tamaño, arrastre,
  opacidad, plegado), alarmas, `edit:command`, cancelar un stream (`ai:chat-cancel`,
  `ai:complete-cancel`), `activity:record-edit` y las confirmaciones de vuelta (`ai:flush-edits-done`).
  Los controles de ventana actúan sobre la ventana **emisora**.
- **`sendSync`** solo para lo que hace falta antes del primer pintado o una vez al cargar el preload:
  `ui-settings:get` y `settings:get-theme` (tema sin parpadeo), `settings:get-language`,
  `window:get-id`, `app:get-hardware`, `app:get-user-name`. Bloquea el renderer: no añadas uno que
  pueda tardar (por eso la lectura de `settings.json` cachea el veredicto de "ilegible", ver
  § "Lectura y escritura de `settings.json`").
- **Eventos main → renderer:** el preload los expone como `window.noteflow.on*(callback)`, que devuelve
  la función para desuscribirse. `notes-updated` lleva `(filePath?, senderId?)`: la ventana que originó
  la escritura se excluye por su `window:get-id`. `filePath` es la carpeta de una nota o, para una nota
  vinculada, la ruta de su `.md` (`syncNote` la desvía a `syncLinkedNote`).
- **Eventos internos del renderer** (`window.dispatchEvent(new CustomEvent('noteflow:…'))`, sin IPC): la
  familia `noteflow:open-*` la atiende `TitleBar.tsx` para abrir Ajustes; `noteflow:open-settings` con
  `detail {section, intent?}` abre una sección concreta.

### El renderer no es de fiar

Main trata lo que llega del renderer (y lo leído del dir de notas, que llega por sync) como no fiable.
Por eso estos canales reciben ids, nunca rutas, comandos ni secretos:

- **Rutas de archivos externos** (`linked:*`): solo entran rutas **concedidas** por un selector nativo
  o por un drop real del SO, de un solo uso. `linked:grant-drop` lo envía el propio preload (listener
  `drop` en captura, solo `isTrusted`) y no está en `window.noteflow`. La escritura saca la ruta del
  registro, nunca del renderer. Detalle en `.agents/context/notes/linked.md`.
- **Lanzar agentes** (`agent-run:*`, `agent-tasks:open-session`, `agent-remote:*`): el renderer nombra la
  nota y las tareas; main lee carpeta, agente y comando de `settings.json`, lee los bloques de `agent.md`
  del disco, construye él los enlaces (`claude://…`) y firma él las peticiones remotas. Un comando o
  enlace personalizado se aprueba en un diálogo nativo. Detalle en `.agents/context/agent-tasks/run.md` y
  `.agents/context/agent-tasks/remote.md`.
- **URLs externas:** `app:open-url` solo abre `https`. Cualquier otro esquema tiene su canal propio que
  construye la URL en main (`agent-run:open-app`, `account:open-checkout`, que no deja cruzar el
  `userId` al renderer, el portal de facturación con su allowlist en `electron/billingPortal.ts`).
- **Secretos:** ningún canal devuelve tokens, API keys, la DEK ni secretos de emparejamiento. Las
  excepciones devuelven el valor **una sola vez** al crearlo: el recovery code de `cloud:setup` /
  `cloud:upgrade-e2ee` y el código de `agent-remote:pair`. Los adjuntos del chat y del perfil quedan en
  una caché de main y al renderer solo van metadatos.
- **Esquema `nflinked:`** sirve solo imágenes con ruta relativa a la carpeta del `.md` de una nota
  vinculada Markdown; rechaza esquemas, unidades, rutas absolutas o UNC, `:` y NUL antes y después de
  decodificar `%xx`.

### Contratos de canales que no se ven en una sola entrada

- **Lecturas de notas con reintento:** `fs:read-all-notes` reintenta (6 × 800 ms) un listado vacío,
  por el `readdir` vacío transitorio de Windows, salvo cuando el archivo local acaba de vaciar el dir
  (`notesDirEmptiedByArchive`). Ver `.agents/context/sync/origin.md` § "Las notas archivadas salen de la
  memoria de cada ventana".
- **Escritura condicionada:** `fs:write-note` no escribe nada y devuelve `{ok: false, changed: true}` si
  el disco no tiene lo esperado (`expectNoteMd` en notas cifradas, `expectFiles` en las demás). Registra
  lo escrito (`ownNoteWrites`) para que el watcher reconozca su eco por contenido.
- **`snippets:set`** emite `snippets-updated`, no `notes-updated`, que recargaría todas las notas.
- **JSON de raíz** (`groups:set`, `folders:set`, `note-order:set`…) se escriben con `writeRootMetadata`:
  atómicos, bajo el lock del fichero y reconocidos por contenido por el watcher. Si los escribe otro
  proceso (el CLI), el watcher emite `groups-updated` y las ventanas recargan solo los grupos.
- **`note-order:set`** separa los ids de notas vinculadas (`lnk:`) al orden local de
  `linked-notes.json`; nunca van a `note-order.json`.
- **Lock compartido con el CLI:** las escrituras de `agent.md` (`agent-tasks:dismiss`, `maintain`,
  `reconcile`, `agent-remote:request` y la purga al cifrar) toman el lock por carpeta de nota del dir de
  ajustes del CLI. Si sigue ocupado a los 2 s responden `busy: true` **sin haber escrito nada**
  (reintentable).
- **`agent-tasks:changed`:** el watcher no emite `notes-updated` por `agent.md` (no es parte de lo que
  muestra el editor); si lo escribió otro proceso, sí lo pasa al catch-up en vivo que lo sube.
- **`ai:flush-edits`:** antes de que un turno de chat o un deshacer lea notas, main pide a la ventana
  principal que escriba sus guardados pendientes y espera `ai:flush-edits-done`.
- **`account:status-changed`** se emite después de aplicar la activación o el apagado de Cloud que
  toque, para que las ventanas recarguen ya con el estado final. La cuenta nunca toca `settings.aiLlm`.
- **`notes-archived`** sale justo antes del `notes-updated` del archivo local, y las ventanas quitan esas
  notas **solo de memoria**: `loadNotes` ignora un resultado vacío si el store tiene notas, así que la
  recarga sola no las quitaría. Ver `.agents/context/sync/origin.md` § "Las notas archivadas salen de la
  memoria de cada ventana".
- **`window:visibility`:** con `backgroundThrottling: false`, `document.hidden` nunca cambia; el cerebro
  3D para su bucle con este evento.
- **Versión Microsoft Store** (`IS_STORE_BUILD`): los canales de actualizar, autostart y conectar el CLI
  cortocircuitan sin escribir ni descargar (`.agents/context/release.md` § "Microsoft Store (MSIX/APPX)").
- **Feedback:** el diagnóstico solo se añade con la casilla marcada (opt-in) y lo compone main; sin
  sesión, con llavero bloqueado o con 401/403 se envía anónimo, y solo un 401 invalida el token.
- **`activity:record-edit`** solo se emite por ediciones del usuario o del agente del chat, nunca desde
  un pull, un import, la migración ni el autoborrado de notas temporales.

## Modelo de almacenamiento

Tres sitios: el **dir de notas** (se sincroniza), el **`userData`** de la app (local) y el **dir de
ajustes del CLI** (local, compartido entre la app y el CLI).

### Dir de notas (sincronizable)

| Plataforma | Ruta por defecto (`defaultNotesDir()` en `electron/syncOrigin.ts`) |
|---|---|
| Windows | `~/noteflow-notes/` |
| Linux | `~/.local/share/noteflow-notes/` (XDG; migra solo desde `~/noteflow-notes` y `~/scratch-notes`) |
| macOS | `~/noteflow-notes/` |

macOS usa la ruta de Windows a propósito: paridad con el CLI y notas visibles en el home. Configurable
en Ajustes → "Choose notes directory"; `NOTEFLOW_NOTES_DIR` lo redirige en la app y en el CLI.

Contenido (formato de las notas en `.agents/context/note-format.md`):

- `<slug>-<id>/` — una carpeta por nota; `.noteflow-format` — marcador de versión (`2`).
- `groups.json` (`{id, name, color, order, archived?}`), `folders.json` (`{id, name, groupId, order,
  icon?}`, `order` dentro de su grupo, `icon` = clave de `src/lib/folderIcons.ts`), `note-order.json`
  (`Record<contextKey, id[]>`, contextKey `ungrouped` | `group:<id>` | `folder:<id>` | `favorites`),
  `templates.json` y `section-colors.json` (nombre de sección normalizado → CSS var del tema o hex
  `#rrggbb`).
- **Campos nuevos en estos JSON:** el CLI, las tools de la IA y el móvil hacen `{...f, name}` al
  renombrar y conservan los campos que no conocen, así que añadir un campo opcional es compatible en los
  dos sentidos.
- **`note-order.json` admite referencias colgantes** (un id sin nota o un contexto sin grupo se ignoran
  al ordenar), pero la app las poda al borrar: `deleteGroup`/`deleteFolder` quitan sus contextos y
  `deleteNote`/`pruneEmptyNote` el id de la nota en todos (`pruneNoteOrder`, `src/lib/sidebarGroups.ts`).
  No lo hacen el CLI (`group`/`folder delete`, `delete`) ni los borrados que llegan por sync.
- No reintroduzcas un validador solo-var en `sanitizeSectionColors`: borraría los colores
  personalizados (hex) al guardar.
- `snippets.json`: array plano de `{id, name, content, createdAt, isDefault?}` en orden de
  visualización; el por defecto es el marcado, o el primero. Cloud lo fusiona por id como
  `templates.json` (si dos dispositivos marcan uno cada uno, el saneador deja el primero). Main conserva
  claves desconocidas de cada ítem. No va en `ui-settings.json` porque el móvil re-sanea ese fichero y
  borraría la clave. Detalle en `.agents/context/editor/editing.md`.
- Grupos, carpetas y colores de sección no están en `settings.json` precisamente para sincronizarse.

### `ui-settings.json` y el espejo del móvil

Apariencia y ajustes del editor que se sincronizan entre dispositivos, más el interruptor de tareas con
agentes (`agentTasks: {enabled}`; solo esa clave, el resto de `agentTasks` es local). Saneador y fusión en
`electron/uiSettings.ts`; `ui-settings:set` recibe un patch parcial que main fusiona sobre el fichero.

- **Espejo en el móvil** (`noteflow-mobile/src/core/uiSettings.ts`): su saneador descarta claves
  desconocidas y re-sanea el fichero antes de cada escritura, así que **todo campo nuevo del esquema se
  añade en los dos** o el móvil lo borra al guardar su apariencia. Lo mismo hace un escritorio anterior
  al cambio. Mientras el móvil publicado no conozca una clave, los escritorios vuelven a su valor por
  defecto tras una escritura del móvil (`reloadUiSettings` conserva el valor en memoria si la clave
  falta).
- **Claves de override tri-estado:** ausente = nunca escrita (los stores caen a las fuentes locales
  antiguas y siembran una vez), `null` = override borrado ("sigue al tema"), valor = valor. Los stores
  (`themeStore`, `editorSettingsStore`) siguen escribiendo también las fuentes locales antiguas
  (`settings.json`, `localStorage`) por compatibilidad con un downgrade; `theme` en `settings.json` es
  esa copia.
- **`agentTasks.enabled`** es tri-estado sin `null`: ausente = vale el `agentTasks.enabled` de
  `settings.json` (main siembra el fichero con él solo si es `true`, una vez por arranque, tras el primer
  pull bueno o sin sync); `true`/`false` = el valor sincronizado, que gana. Main iguala la copia local al
  valor sincronizado siempre que el fichero tenga uno.
- **No se sincronizan** (por dispositivo): idioma (`settings.json`), escala de UI
  (`noteflow-ui-scale`), estilo de las secciones en el sidebar (`noteflow-sidebar-sections`), ancho del
  chat del editor (`noteflow-ai-chat-width`) y barra de formato plegada o fija
  (`noteflow-formatting-toolbar`), estos cuatro en `localStorage`.

### Ajustes locales: `settings.json`

En `app.getPath('userData')`: `%APPDATA%\noteflow\` (Windows), `~/.config/NoteFlow/` (Linux,
`$XDG_CONFIG_HOME` si existe), `~/Library/Application Support/NoteFlow/` (macOS). Electron toma el nombre
del `productName` de `package.json` (`NoteFlow`), no de `name`. En Windows la carpeta puede verse como
`noteflow` si la creó antes el CLI: es la misma (NTFS no distingue mayúsculas).

**Todos los módulos leen el fichero entero, cambian su parte y lo reescriben**, así que cualquier clave
sobrevive a las escrituras de los demás. Claves de primer nivel (forma exacta en los saneadores y tipos):

- `theme` (copia antigua), `language`, `openAtLogin`, `uiState` (nota y sección activas, grupos y
  carpetas plegados, `sidebarMode`; el handler fusiona sin sanear y el renderer valida al leer),
  `startupStickies`, `stickyBounds` (por PC, `electron/stickyBounds.ts`), `whatsNewSeen`,
  `welcomeNoteSeeded`, `aiChatWindow.bounds`.
- `githubSync` (token cifrado, `owner`, `repo`, `repoId` numérico, que sobrevive a renombrados),
  `syncOrigin`, `account` (refresh token cifrado, `entitlementsCache`), `accountRestore`, `cloudSync`.
- `ai`, `aiLlm` (config por proveedor; API keys cifradas en `byPreset[*].encryptedApiKey`, nunca
  cruzan al renderer), `aiAutocomplete`, `aiProfile`.
- `agentTasks` y `remoteHosts` (tareas con agentes y "Run en otro equipo").
- `spellcheck` (corrector ortográfico, por equipo: los diccionarios dependen del sistema;
  `.agents/context/editor/spellcheck.md` § "Ajustes y diccionarios").

#### Reglas por clave

- **`cloudSync.encryptedDek`** solo se guarda si `safeStorage` está disponible; nunca con el fallback
  base64.
- **`aiAutocomplete.enabled`** es local a propósito y apagado por defecto. Motivo: es una decisión de
  privacidad por dispositivo (activado, envía al proveedor el texto cercano al cursor, el título y los
  nombres de las secciones). Hoy el autocompletado está inactivo y el valor se conserva
  (`.agents/context/ai/autocomplete.md`).
- **`aiManagedCatalog`** (caché del catálogo de la IA retirada) la borra el arranque; no se vuelve a
  escribir.
- **`syncOrigin`** (por backend: GitHub `repoId` + `owner`/`repo`; Cloud `userId` + `email`; opcionales
  `stale` y `notesDir`, un registro solo cuenta para su dir) lo escriben la app y el CLI con
  read-modify-write; `disconnectGitHub` no lo borra. Ver `.agents/context/sync/origin.md` § "El dato `settings.syncOrigin`".
- **`accountRestore`** es una activación pendiente de Cloud, sin secretos (email y un booleano): la escribe el sign-out o el sign-in con entitlements aún desconocidas; se consume al
  llegar y un login nuevo la sustituye (`.agents/context/cloud/settings.md` § "Al iniciar sesión").
- **`agentTasks`**: la saneada por `sanitizeAgentTaskSettings` (`electron/agentTasks.ts`); ausente =
  valores por defecto. Reglas que no se ven en el saneador:
  - `onFinish` y `batchMode` tienen por defecto `review` y `parallel`; un valor ausente o basura se lee
    así, y la clave solo se escribe cuando el usuario la elige (quien eligió otro valor lo conserva).
    Igual con las de lanzamiento, `models` y `efforts`; `enabled`, `staleMinutes` y `discardAfterDays`
    se escriben en cada cambio.
  - `folders` y `approved` (hashes de comandos o enlaces personalizados aprobados) **solo los escribe
    main tras un diálogo nativo**; `agent-tasks:set-settings` ignora esas claves y `folders` no viaja al
    renderer con los ajustes.
  - `remote` (este equipo como anfitrión): `enabled`/`name`/`permissions`/`agent` solo por
    `agent-remote:set`; `pairs`, `hostId` y `consumed` solo los escribe main. Ningún IPC devuelve un
    secreto salvo el código de un par recién creado, una vez.
  - El CLI lee `onFinish`, `staleMinutes`, `agent` y `agentCommand` de esta misma clave cuando comparte
    fichero (solo en Windows); `batchMode`, `models` y `efforts` le llegan siempre por argumentos
    (`--parallel`, `--model`, `--effort`) y, sin fichero compartido, también `--agent`.

#### Lectura y escritura de `settings.json`

Todos los writers de la app (y `electron/cliConnect.ts` sobre el `settings.json` del CLI) pasan por
`writeSettingsFile` / `readSettingsFile` (`electron/settingsFile.ts`); el CLI aplica las mismas reglas.
Un writer nuevo debe usar estos helpers; quien necesite decidir antes de escribir usa
`readSettingsStrict` (`null` = ilegible, sin recuperación).

- **Escritura atómica:** tmp en el mismo dir creado en `0600` (`flag: 'wx'`) + `rename` (un symlink se
  resuelve y se escribe a través). En Windows un `rename` rechazado (EPERM/EBUSY/EACCES, antivirus u
  otro proceso) se reintenta y, si sigue, se escribe in situ. Un tmp que no naciera en `0600` desharía el
  endurecimiento de permisos.
- **Nunca escribir un `{}` falso:** ausente → `{}` normal. Existe pero no se lee → reintentos
  (5 × 25 ms); si sigue ilegible devuelve un `{}` **marcado** (`noteflow.settingsUnreadable`, enumerable
  para que `{...settings, clave}` lo herede) que sirve para leer valores por defecto pero que
  `writeSettingsFile` rechaza (`SettingsUnreadableError`; `main.ts` lo registra sin lanzar, el CLI sale
  con error). Motivo: un read-modify-write durante la escritura a medias de otro proceso guardaba solo
  su clave y borraba el resto.
- **Fichero corrupto (solo la app):** si el contenido ilegible es idéntico en todos los reintentos
  (bytes, mtime y tamaño), se renombra a `settings.json.corrupt-<fecha>` y a partir de ahí cuenta como
  ausente. Un veredicto "ilegible" persistente se cachea por mtime + tamaño, porque los IPC síncronos de
  tema e idioma bloquean el renderer. El CLI no recupera: rechaza y sale con 1.

#### Secretos y modelo de amenaza

La app cifra los secretos con `safeStorage` (base64 solo si el SO no lo ofrece). El CLI comparte
`settings.json` con la app **solo en Windows** (`%APPDATA%\noteflow`); en Linux usa
`~/.config/noteflow`, otra carpeta que la de la app (sensible a mayúsculas), y en macOS también otra.
El CLI no tiene `safeStorage`: guarda su token de GitHub (o la copia `cliGithubToken` que escribe
"Connect the CLI too") y su refresh token de Cloud (`cliAccount`) en base64, protegidos por el permiso
`0600` del fichero. Decisión: `.agents/decisions/architecture-cli-secrets-base64.md`.

### Otros ficheros locales del `userData`

Nada de esto va al dir de notas ni se sincroniza.

- `ai-chats.json` — historial de chats.
- `activity-log.json` — `{version: 1, days: {'YYYY-MM-DD' (día local): noteId[]}}`, ediciones del
  usuario por día en este dispositivo; solo ids (nunca títulos ni contenido), poda a 120 días, tmp +
  rename sin `0600` (no guarda secretos). Aparte para no engordar `settings.json`.
- `linked-notes.json` + `linked-notes-cache/<id>.md` (último contenido conocido) + `<id>.draft.json`
  (cambios sin escribir) — notas vinculadas. Su `order` guarda las listas completas de los contextos
  con alguna vinculada; `transient` = abierta desde el SO y descartable. Ver
  `.agents/context/notes/linked.md`.
- `notes-archive/<etiqueta>-<fecha>/` (`manifest.json` + `notes/`) — copias locales de "Usar solo las
  notas del remoto"; nunca se borran solas (`electron/notesArchive.ts`).
- `sync-state.json` (GitHub) y `cloud-sync-state.json` (Cloud) — journals de sync, atómicos con copia
  `.bak`; llevan una copia de las bases para versiones anteriores, pero las bases de verdad están en el
  dir de ajustes del CLI (`.agents/context/sync.md` § "Qué es una base y dónde vive"). `cloud-base-content/<sha-256>` guarda los textos de base de Cloud de la
  app.
- `tmp/agent-run-*` — temporales de un *Run* (se limpian solos).

### Dir de ajustes del CLI (compartido app ↔ CLI)

`%APPDATA%\noteflow` en Windows (el mismo que el `userData` de la app), `$XDG_CONFIG_HOME/noteflow` o
`~/.config/noteflow` en el resto, **también en macOS**. Además del `settings.json` del CLI, la app y el
CLI se coordinan ahí, sin sincronizarlo nunca:

- `sync-bases/<clave>/` — almacén de bases por dir de notas, backend y repo o cuenta.
- `agent-locks/` — locks por nota, por JSON de raíz y del almacén; marcas `.sending` de envíos en curso
  y `.claim` de claims sin confirmar.
- Del CLI: `cli-github-state.json`, `cli-cloud-state.json`, `cli-cloud-base-content/`,
  `github-metadata-backups/`, `cloud-metadata-backups/` y `agent-reports/`. La app lee de ahí los
  `.sending`, el `pendingDirDeletes` del CLI y sus `pendingUpserts` de Cloud.

### Nota de bienvenida (`welcomeNoteSeeded`)

Al arrancar, tras la migración v1→v2 y antes del pull inicial y del watcher,
`seedWelcomeNoteIfFirstRun()` (`main.ts`; decisión pura en `electron/welcomeNote.ts`) crea la nota solo
en una **instalación nueva**:

- `settings.json` **no existe** todavía. Es la señal fiable: nada lo escribe antes en el arranque y un
  usuario que actualiza ya lo tiene (entonces solo se apunta la clave). En Windows el CLI comparte el
  fichero, así que quien usó el CLI antes tampoco recibe la nota.
- El dir de notas no tiene ninguna nota (dir ilegible = "tiene notas"; el listado se reintenta como en
  `fs:read-all-notes`, salvo si este arranque acaba de crear el dir).
- No hay GitHub Sync ni Cloud con `enabled: true`.

En cualquier otro caso solo se escribe la clave, así que la nota no vuelve si el usuario la borra. Un
`settings.json` que existe pero no parsea no se toca. Si falla escribir la nota, se borra la carpeta a
medias y no se apunta la clave. La nota es **solo-local** (`localOnly: true`), en el idioma de la UI y
con las teclas de la plataforma.
