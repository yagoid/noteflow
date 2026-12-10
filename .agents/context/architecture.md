# NoteFlow — Arquitectura, IPC y almacenamiento

- [Repositorio y proyectos relacionados](#repositorio-y-proyectos-relacionados)
- [Estructura de directorios](#estructura-de-directorios)
- [Arquitectura IPC (Electron)](#arquitectura-ipc-electron)
- [Handlers IPC (fuente de verdad: `electron/main.ts` + `electron/preload.ts`)](#handlers-ipc-fuente-de-verdad-electronmaints--electronpreloadts)
- [Modelo de almacenamiento](#modelo-de-almacenamiento)

## Repositorio y proyectos relacionados

- **GitHub:** https://github.com/yagoid/noteflow
- **Rama principal:** `main`
- **Directorio local:** raíz del repo clonado (la ruta absoluta varía por máquina).
- **Versión actual:** ver `package.json` (`version`). Convención `vX.Y.Z`.
- **Licencia:** ver el campo `license` de `package.json`.
- **Documentación del proyecto:** vive en `.agents/context/*.md` (este directorio); el **índice/mapa**
  está en el `AGENTS.md` de la raíz, que se carga en cada sesión.
- **Proyectos/skills hermanas:**
  - `noteflow-features` (skill) → funcionalidades, UI, UX, atajos (perspectiva de producto/usuario).
  - `noteflow-cli` (skill) → guía del CLI companion para agentes (lo que el CLI no avisa); la referencia completa es `noteflow help <comando>`.
  - `noteflow-mobile` (skill) → app móvil hermana (React Native + Expo), comparte el formato de nota.

## Estructura de directorios

```
noteflow/
├── electron/
│   ├── main.ts          # Proceso principal: IPC, tray, ventanas, settings, alarmas,
│   │                    #   auto-update, temp-notes, single-instance, fs.watch, sticky anim
│   ├── preload.ts       # Bridge IPC expuesto al renderer como window.noteflow
│   ├── noteFormat.ts    # Formato v2 en el main (espejo de src/lib/noteUtils.ts):
│   │                    #   parseNoteDir, serializeNoteFolder, listNoteDirs, parser legacy v1
│   ├── agentTasks.ts    # Tareas para agentes — lógica PURA: marcador 🤖 de la línea, bloques de agent.md
│   │                    #   (parser/serializador = los del CLI), huérfanos, descarte, ids, ajustes y las
│   │                    #   reglas de agent.md en el sync. MISMO TEXTO que src/lib/agentTasks.ts — testeado
│   ├── agentTasksFile.ts # …lo que main hace con agent.md (lógica de los handlers agent-tasks:*, purga al
│   │                    #   cifrar) con disco/sync/ventanas inyectados — testeado con una carpeta en memoria
│   ├── agentLock.ts     # …el lock entre procesos que comparte con el CLI (misma ruta y formato) y la
│   │                    #   escritura atómica de agent.md; todo inyectado — `.agents/context/cli/core.md` § CLI "Lock entre procesos"
│   ├── agentRun.ts      # Tareas con agentes → "Run", lógica PURA: validación de lo que manda el renderer,
│   │                    #   argumentos de `noteflow run`, script lanzador por plataforma, elección de terminal,
│   │                    #   enlace de la app de escritorio y su denylist — patterns.md "Tareas con agentes: ejecutar"
│   ├── agentRunIo.ts    # …su IO (handlers agent-run:*): carpeta por nota, temporales en userData/tmp,
│   │                    #   dry-run del CLI, spawn de la terminal, shell.openExternal, portapapeles
│   ├── agentRemote.ts   # "Run en otro equipo", lógica PURA: emparejamiento (código nfrun1), firma HMAC de la
│   │                    #   petición en agent.md, comprobaciones del anfitrión — patterns.md "…ejecutar desde otro dispositivo"
│   ├── agentRemoteHost.ts # …la ronda del anfitrión y la petición del solicitante (disco, lock y lanzamiento inyectados)
│   ├── confirmWindow.ts # confirmInAppWindow: el «¿seguro?» con diseño propio en una ventana de main (modal,
│   │                    #   sandbox, página data: sin script, respuesta solo de ESA ventana) — patterns.md
│   │                    #   «Confirmaciones en una ventana de main»; su parte PURA (colores del tema
│   │                    #   comprobados + HTML) en confirmWindowLook.ts y su preload en confirmPreload.ts
│   ├── systemNode.ts    # …localizar el Node.js del equipo (PURA, fs/spawn inyectados): en Windows el CLI
│   │                    #   corre en la terminal con node.exe, no con el binario de la app (sin consola)
│   ├── migration.ts     # Migración única v1→v2 (flat .md → carpetas), idempotente
│   ├── localOnlyNotes.ts # Notas solo-locales (`localOnly: true` en note.md): detección + carpetas que el
│   │                    #   sync puede tocar (listSyncedNoteDirs) — testeada; ver sync.md "Notas solo-locales"
│   ├── linkedNotes.ts   # Notas vinculadas (archivo de texto externo editado en su sitio: Markdown o texto
│   │                    #   plano): validación texto/binario, registro + caché en userData,
│   │                    #   watchers por carpeta padre, escritura atómica con huella, assets/ — testeado con
│   │                    #   ficheros reales; ver `.agents/context/notes/linked.md` § "Notas vinculadas"
│   ├── linkedNotesLogic.ts # Pura: saneo del registro, rutas, texto vs binario (NUL/UTF-8), split/reensamblado
│   │                    #   byte-exacto (BOM/EOL/frontmatter solo en Markdown),
│   │                    #   decisiones eco/conflicto, nombres en assets/, notas temporales — testeada
│   ├── welcomeNote.ts   # Nota de bienvenida de la primera ejecución (decisión pura + contenido EN/ES) —
│   │                    #   testeada; la crea main.ts al arrancar (seedWelcomeNoteIfFirstRun)
│   ├── githubSync.ts    # Sync con GitHub (Device Flow OAuth, push/pull por carpeta,
│   │                    #   Trees API, migración remota, cifrado token)
│   ├── cliConnect.ts    # Ajustes → Sync → "Connect the CLI too": ejecuta el CLI empaquetado (Cloud) y
│   │                    #   escribe su settings.json (GitHub); lógica pura en cliConnectLogic.ts — ver `.agents/context/cli/core.md` § CLI
│   ├── syncState.ts     # Lógica pura del journal de mutaciones (la usan GitHub y Cloud) + decisiones de
│   │                    #   tres vías de la subida condicionada y de la regla de borrado de GitHub — ver sync.md
│   ├── syncStateFile.ts # Disco de sync-state.json / cloud-sync-state.json: escritura atómica + copia .bak
│   │                    #   (lo leído del .bak no autoriza borrados pendientes) — ver sync.md "Modelo del sync"
│   ├── baseStore.ts     # PURA, sin imports: el almacén de bases compartido por la app y el CLI
│   │                    #   (sync-bases/<clave>/state.json: files, sent, revived, legacy, restored; I1–I5,
│   │                    #   importación de los ficheros de estado de antes) — generado también en el CLI
│   ├── diskBases.ts     # …su lado de disco en la app: ruta (dir de ajustes del CLI), lock del almacén y de
│   │                    #   las notas, BaseView (la copia de las bases de cada motor), lo que la app lee del
│   │                    #   CLI (.sending, pendingDirDeletes, pendingUpserts) — ver sync.md "Modelo del sync"
│   ├── sectionMerge.ts  # PURA, sin imports: fusión por ítems de una sección (mergeSectionText) y por bloques de
│   │                    #   agent.md (mergeAgentDoc, identidad del claim) — la única fuente: main, renderer
│   │                    #   y CLI (generado por scripts/gen-cli-section-merge.cjs) — ver sync.md
│   ├── anchorMerge.ts   # PURA, sin imports: fusión de note.md por campos (mergeAnchorTexts), «solo cambian
│   │                    #   los sellos» (anchorOnlyStamps, settleAnchorUpload), relistado — generado en el CLI
│   ├── metadataMerge.ts # PURA, sin imports: fusión a tres vías de los JSON de raíz (mergeMetadata) — generado en el CLI
│   ├── conflictCopy.ts  # Lado disco de las copias de conflicto y de las copias «sin cifrar» (escribir la copia +
│   │                    #   aviso de sesión), compartido por cloudSync.ts y githubSync.ts — ver sync.md / monetization.md
│   ├── githubMerge.ts   # Pura: fusión por fichero del camino de conflicto del pull de GitHub (adapta los shas
│   │                    #   a planThreeWayDir, el planificador de Cloud) — ver sync.md "Subida condicionada"
│   ├── githubMetadata.ts # Pura: decisión del pull de un JSON de raíz (GitHub y, con planCloudMetadataRow, Cloud) — ver sync.md
│   ├── mirrorPlan.ts    # Lógica pura del espejo local→GitHub (plan + allowlist de borrado) — ver sync.md
│   ├── syncOrigin.ts    # Origen del dir de notas por backend (settings.syncOrigin): decisión pura proceed/ask
│   │                    #   (stale, dir del registro), identidades, etiquetas, RMW del settings y defaultNotesDir()
│   │                    #   (el dir por defecto; main.ts lo usa) — testeada; ver sync.md "Origen del dir de notas"
│   ├── notesArchive.ts  # Archivo local de las notas sincronizables ("usar solo las del remoto"): mover sin
│   │                    #   borrar, EXDEV, rollback, metadatos filtrados, manifest — testeado; ver sync.md
│   ├── syncHistory.ts   # Lógica pura del historial de actividad en memoria (gráfica de la tarjeta de sync) — ver sync.md
│   ├── activityLog.ts   # Lógica pura del log de ediciones por día y dispositivo (userData/activity-log.json):
│   │                    #   parse/dedupe/poda — testeada; lo persiste main (canales activity:*)
│   ├── syncProvider.ts  # Interfaz SyncProvider + getActiveSyncProvider() (GitHub ⟂ Cloud) — ver sync.md
│   ├── snippetsFile.ts  # Pura: saneo de snippets.json (fragmentos del toolbar) en lectura y escritura — testeada
│   ├── whatsNewSeen.ts  # Pura: saneo/unión de settings.whatsNewSeen (tour "What's new") — testeada;
│   │                    #   espejo de src/lib/whatsNew.ts — ver patterns.md
│   ├── stickyBounds.ts  # Pura: geometría y estado plegado recordados de las stickies
│   │                    #   (settings.stickyBounds, por PC): saneo/LRU/visibilidad en displays —
│   │                    #   testeada; ver `.agents/context/desktop/windows.md` § Ventanas sticky
│   ├── stickyPill.ts    # Pura: geometría de la sticky plegada (lado, pila, ventana alrededor del título)
│   │                    #   y región redondeada de setShape — testeada; misma sección
│   ├── windowPlacement.ts # Pura: placeWindowAtPoint (ventana de sección abierta donde se soltó una
│   │                    #   nota arrastrada fuera) — testeada; ver `.agents/context/desktop/windows.md` § Ventanas de sección
│   ├── tempNoteExpiry.ts # Lógica pura: cuándo puede correr el autoborrado de notas temporales
│   │                    #   (con sync, solo tras un pull limpio) — testeada; ver patterns.md
│   ├── updateAsset.ts   # Lógica pura del auto-update: qué asset/URL ofrecer por plataforma y
│   │                    #   allowlist de rutas descargables — testeada; ver patterns.md
│   ├── drawingText.ts   # Pura: dibujos como texto para la IA (marcador `[drawing #n: …]`, restauración en
│   │                    #   update_section, tags) — ESPEJO de src/lib/drawing/drawingCollapse.ts, con test de paridad
│   ├── navigationGuard.ts # Pura: ninguna ventana abre ni navega a contenido remoto (setWindowOpenHandler +
│   │                    #   will-navigate en todo webContents) — testeada; ver `.agents/context/editor/drawing.md` § "Bloque de dibujo"
│   ├── relaunchArgs.ts  # Pura: args del relanzamiento tras salir de un lanzamiento que llegó durante la
│   │                    #   salida (second-instance) y del «Restart NoteFlow» (restartArgv) — testeada;
│   │                    #   ver `.agents/context/desktop/windows.md` § Single instance
│   ├── gpuStatus.ts     # Pura: aceleración por GPU a partir de getGPUFeatureStatus (unknown/hardware/
│   │                    #   software, `lost`, `crashed`) — testeada; ver `.agents/context/ai/brain-2d.md` § "Cerebro sin aceleración gráfica"
│   ├── openWithArgs.ts  # Pura: qué argumentos de un lanzamiento (argv, second-instance, open-file) son
│   │                    #   archivos a abrir ("Abrir con NoteFlow") — testeada; ver `.agents/context/notes/linked.md` § "Notas vinculadas"
│   ├── v8Flags.ts       # Pura: valor del switch `js-flags` de los renderers (`--heap-growing-percent=30`,
│   │                    #   acota el crecimiento del heap de V8/Blink) — testeada; ver `.agents/context/desktop/windows.md` § Memoria del renderer
│   ├── feedback.ts      # Formulario de feedback (Ajustes → About): INSERT en public.feedback vía PostgREST,
│   │                    #   con el token de la sesión si la hay y si no anónimo (no exige cuenta) — migración 0015
│   ├── feedbackLogic.ts # Pura: validación del payload (tipo, mensaje 1..5000, email opcional laxo), fila a
│   │                    #   insertar y decisión ante 401/403 — testeada (incluye el espejo de límites de la 0015)
│   ├── account.ts       # Cuenta NoteFlow (Supabase Auth email+OTP vía REST, sesión en main,
│   │                    #   refresh token cifrado, entitlements) — ver monetization.md
│   ├── accountTransition.ts # Lógica pura del sign-out/sign-in: qué apagar (Cloud, DEK, IA gestionada),
│   │                    #   qué activar al iniciar sesión o al suscribirse (registro accountRestore,
│   │                    #   baseline de entitlements) — testeada; ver monetization.md §§ 3-4
│   ├── cloudAccessErrors.ts # Pura: errores etiquetados "sin token" (sin sesión / inalcanzable /
│   │                    #   llavero bloqueado) y su mensaje — testeada; ver `.agents/context/monetization/account.md` § 2 (token discriminado)
│   ├── cloudConfig.ts   # URL + anon key del proyecto Supabase real (la anon key es pública por diseño)
│   ├── cloudCrypto.ts   # Capa criptográfica pura de NoteFlow Cloud (DEK/KEK/recovery, AES-GCM, path_key)
│   ├── cloudKeys.ts     # Sesión de claves E2EE en main (setup/unlock/lock, DEK solo en memoria,
│   │                    #   cache safeStorage) + helper supabaseRest — ver `.agents/context/cloud/overview.md` § 4
│   ├── cloudSync.ts     # Motor de sync de NoteFlow Cloud (push/pull/tombstones vía PostgREST)
│   ├── cloudSyncLogic.ts# Lógica pura del motor (mapeo fila↔fichero, conflictos, cursor) — testeada
│   ├── cloudVersions.ts # Historial de versiones por sección (lista / descifra / captura antes de
│   │                    #   restaurar vía RPC cloud_snapshot_file) — ver `.agents/context/cloud/overview.md` § 4
│   ├── cloudVersionsLogic.ts # Lógica pura del historial (endpoints, validación del destino, mapeo
│   │                    #   de filas y de errores HTTP) — testeada (tests/electron/cloudVersions.test.ts)
│   ├── entitlements.ts  # computeEntitlements(rows) pura ({ai,cloud} desde subscriptions)
│   └── ai/              # Índice semántico local + LLM ("El Cerebro" Fases 1-3)
│       ├── protocol.ts  #   Tipos de mensajes worker↔main + constantes (modelo, schema)
│       ├── aiIndex.ts   #   Lifecycle del worker en el main (fork/respawn, debounce, API)
│       ├── aiWorker.ts  #   utilityProcess: embeddings (Transformers.js) + SQLite index
│       ├── chatContext.ts #  Contexto explícito del chat del editor → bloques del prompt (puro, testeado)
│       ├── chatUndo.ts  #   Deshacer ediciones del agente: snapshots/huella/plan (puro, testeado)
│       ├── autocomplete.ts #  Autocompletado del editor: petición SSE a <ai-proxy>/autocomplete, cleanSuggestion y backoff (puro, testeado)
│       └── llm/         #   Proveedor LLM (Fase 3, corre en main; key NUNCA va al renderer)
│           ├── presets.ts          #     Catálogo de proveedores (anthropic | openai-compatible)
│           ├── managedCatalog.ts   #     Catálogo de modelos de NoteFlow AI (del proxy, cacheado; puro, testeado)
│           ├── types.ts            #     LlmProvider, ChatMessage, config (por preset)
│           ├── secret.ts           #     Cifrado de API key (safeStorage, espejo de githubSync)
│           ├── anthropic.ts        #     Provider SDK @anthropic-ai/sdk (messages.stream)
│           ├── openaiCompatible.ts #     Provider fetch SSE (OpenAI/DeepSeek/MiniMax/Ollama/…)
│           └── index.ts            #     getProvider/resolveConfig/toPublic + DEFAULT_LLM_CONFIG
├── cli/
│   ├── noteflow.js      # CLI companion (Node.js standalone, sin deps de Electron). Lleva entre marcas
│   │                    #   `// <generated …>` sectionMerge/anchorMerge/metadataMerge/baseStore de electron/
│   │                    #   (scripts/gen-cli-section-merge.cjs; --check y un test fallan si no coinciden)
│   ├── noteflow.cmd     # Wrapper Windows cmd.exe (entra en PATH vía NSIS) — ⚠ trunca argv multilínea
│   ├── noteflow.ps1     # Wrapper PowerShell (PS lo prefiere sobre .cmd en PATH; pasa argv multilínea/Unicode intactos, reenvía stdin de la tubería en UTF-8 y fuerza OutputEncoding UTF-8 — ver `.agents/context/cli/core.md` § CLI; con ExecutionPolicy Restricted falla → usar noteflow.cmd o RemoteSigned)
│   ├── install-cli.sh   # Instalador headless Linux/RPi (curl | sudo bash)
│   └── noteflow-cli/SKILL.md  # Skill publicada del CLI (npx skills add ...)
├── build/
│   ├── nsis-include.nsh        # NSIS (Win): resources\cli en el PATH de usuario, "Abrir con NoteFlow", reescritura de los accesos directos al actualizar (release.md) y arranque de la app al terminar de instalar — actualización in-app, instalación a mano o primera (`noteflowStartAfterInstall`, `.agents/context/desktop/platform.md` § Auto-update)
│   ├── linux-postinstall.sh    # deb: setuid chrome-sandbox + symlink CLI en /usr/local/bin
│   └── linux-postremove.sh     # deb: limpia symlink CLI y statoverride del sandbox
├── src/
│   ├── App.tsx           # Raíz React: router por hash (#sticky / #section-window / principal),
│   │                    #   fija el rol de ventana del store; carga notas, atajos globales, paneles split
│   ├── main.tsx          # Entry point renderer, init de tema
│   ├── stores/
│   │   ├── notesStore.ts             # Estado de notas (Zustand) — loadNotes (batch), CRUD, paneles del
│   │   │                             #   split (openPanes/activePaneId), escrituras en cola por nota
│   │   │                             #   (updateSection/mutateSections), rol de ventana (main/sticky/section)
│   │   ├── groupsStore.ts            # Grupos — persistidos en groups.json (IPC)
│   │   ├── templatesStore.ts         # Plantillas de nota — persistidas en templates.json (IPC)
│   │   ├── snippetsStore.ts          # Fragmentos del toolbar — snippets.json (IPC, carga perezosa, autoguardado)
│   │   ├── themeStore.ts             # Tema/fuente/acento/colores editor + último tema oscuro/claro — SINCRONIZADO en ui-settings.json (IPC sendSync); escala de UI y estilo de secciones del sidebar en localStorage (por dispositivo)
│   │   ├── languageStore.ts          # Idioma UI (i18n) — settings.json vía IPC; dict de src/i18n; cambio en caliente vía broadcast
│   │   ├── editorSettingsStore.ts    # Fuente/tamaño/ancho legible/índice (TOC)/tareas marcadas al final/qué abre el clic en una nota — SINCRONIZADO en ui-settings.json (IPC)
│   │   ├── sectionTagColorsStore.ts  # Color por nombre de sección — section-colors.json
│   │   ├── aiStore.ts                # Estado del índice IA (enabled, related, grafo, progreso) vía IPC ai:*
│   │   ├── aiAutocompleteStore.ts    # Autocompletado con IA del editor: interruptor (settings.json local vía IPC ai:autocomplete-*), plan usable y bloqueo temporal
│   │   ├── agentTasksStore.ts        # Tareas con agentes: ajustes `agentTasks`, bloques de agent.md de las notas abiertas (y, mientras la vista de agentes está abierta, de sus proyectos con marcadores), reloj de "sin señal" y mantenimiento (patterns.md)
│   │   ├── agentsViewStore.ts        # Vista de agentes del cerebro: estado de UI de la sesión (proyecto enfocado, tarea elegida, hechas, alta en sitio…)
│   │   ├── whatsNewStore.ts          # Tour "What's new": ids vistos (settings.json vía IPC whats-new:*) + tour abierto
│   │   ├── identityStore.ts          # Cuenta (sesión + plan) y backend de sync vivo para la línea de identidad del pie del sidebar (account:/sync:/cloud: status, ref-count connectIdentity)
│   │   ├── drawingEditorStore.ts     # Sesión del lienzo de dibujo de esta ventana (NodeView → overlay), `available`
│   │   └── aiChatStore.ts            # Estado del chat/LLM (config por proveedor, modelos, mensajes, sesiones) vía IPC ai:llm-*/ai:chat*/ai:chats-*
│   ├── components/
│   │   ├── Editor/
│   │   │   ├── Editor.tsx               # Instancia TipTap (conversión md↔html en lib/markdownHtml.ts)
│   │   │   ├── externalDoc.ts           #   contenido externo en el editor rico: qué documento es, fusión y reemplazo sin mover el caret
│   │   │   ├── editorExtensions.ts      #   extensiones que definen el esquema (nodos/marcas/atributos); las usan Editor.tsx y el harness de round-trip
│   │   │   ├── NoteEditor.tsx           # Wrapper con tabs de secciones (click derecho → NoteContextMenu), atajos de fuente
│   │   │   ├── undoHistory.ts           #   cachés (una por ventana) del historial undo/redo por sección + poda al borrar/bloquear (ver patterns.md)
│   │   │   ├── EditorToolbar.tsx        # Toolbar de formato
│   │   │   ├── SnippetsButton.tsx       #   botón partido de fragmentos (insertar el por defecto / elegir) + SnippetsModal.tsx
│   │   │   ├── snippetCommands.ts       #   inserción de un fragmento expandido como markdown (slice inline o de bloques)
│   │   │   ├── EditorToc.tsx            # Índice flotante H1–H3 (+ useEditorToc.ts: lectura del doc)
│   │   │   ├── DeadlineTaskItem.ts      # Extensión TipTap: task item con deadline+alarma+importancia
│   │   │   ├── DeadlineTaskItemView.tsx # NodeView React para DeadlineTaskItem (asa ⋮⋮, casilla, botón único → menú de tarea)
│   │   │   ├── taskDrag.ts              #   arrastrar tareas por el asa (ghost, línea de drop, auto-scroll)
│   │   │   ├── taskToggle.ts            #   marcar/desmarcar (+ "marcadas al final" con animación FLIP)
│   │   │   ├── ListItemMove.ts          #   Alt+↑/↓: mover el ítem de lista con sus subítems
│   │   │   ├── pointerDrag.ts           #   helpers del drag por pointer events (kanban + tareas)
│   │   │   ├── TaskPickers.tsx          # Menú de tarea (importancia + deadline/alarma) + pickers separados de las tarjetas kanban
│   │   │   ├── taskBadge.ts             #   helpers compartidos: urgencia y palabras de la fecha límite, atajos de fecha, posición de pickers/menú (testeado)
│   │   │   ├── TaskDueBadge.tsx         #   la fecha límite de una tarea/tarjeta: icono + "today"/"Fri 21"/"Nov 21", o la hoja de calendario junto a un chip de agente (+ taskDue.ts: su tooltip)
│   │   │   ├── KanbanBoard.ts           # Nodo TipTap atom del tablero kanban (ver patterns.md)
│   │   │   ├── KanbanBoardView.tsx      #   NodeView React: columnas, drag & drop, menús, búsqueda
│   │   │   ├── KanbanParts.tsx          #   piezas: tarjeta, editor inline, menú de opciones
│   │   │   ├── kanbanCommands.ts        #   insertar tablero, lista de tareas ↔ tablero
│   │   │   ├── DrawingBlock.ts          # Nodo atom del bloque de dibujo (atributo { kind, attrs, body }) + Ctrl+Enter = editar, Enter = línea debajo
│   │   │   ├── DrawingBlockView.tsx     #   NodeView: tarjeta con vista previa perezosa (SVG inline), Editar, asa de alto
│   │   │   ├── drawingCommands.ts       #   insertDrawing (`/draw`), evento de edición
│   │   │   ├── SectionRelation.ts       # Nodo inline atom de relación sección↔sección (+ SectionRelationView.tsx)
│   │   │   ├── SlashCommands.ts         # Menú `/` (@tiptap/suggestion) + SlashCommandMenu.tsx
│   │   │   ├── AiGhostText.ts           # Autocompletado con IA: texto fantasma en el cursor (Tab acepta, Esc descarta) — ver ai.md
│   │   │   ├── SectionLinkPicker.tsx    # Buscador de secciones del comando "Link section"
│   │   │   ├── CodeBlockWithCopy.tsx    # NodeView: code block con botón copiar
│   │   │   ├── ResizableImage.tsx       # NodeView: imagen redimensionable
│   │   │   ├── tableOps.ts              # Comandos de tabla (una transacción): mover/ordenar/duplicar/vaciar/borrar… (ver patterns.md)
│   │   │   ├── TableControls.tsx        #   capa sobre las tablas: asas de fila/columna, barras «+», arrastrar para reordenar
│   │   │   ├── TableMenu.tsx            #   menú de tabla común (asas, clic derecho, toolbar) + tableMenus.ts (entradas)
│   │   │   ├── TableContextMenu.tsx     #   clic derecho en una celda
│   │   │   ├── TableButton.tsx          #   botón de la toolbar: menú de la tabla o TableSizePicker.tsx (insertar)
│   │   │   ├── tableDom.ts              #   <table> del DOM ↔ tablePos, medir filas/columnas
│   │   │   ├── TableKeymap.ts           #   atajos de tabla (Alt+↑/↓, Mod+Enter, Mod+D…; acordes en lib/tableShortcuts.ts)
│   │   │   ├── tableClipboard.ts        #   copiar celdas como TSV, handlePaste del editor, normalizar tablas pegadas
│   │   │   ├── SearchHighlightExtension.ts # Resaltado de matches de búsqueda in-note
│   │   │   ├── InNoteSearchBar.tsx      # Barra búsqueda dentro de la nota (modo markdown)
│   │   │   └── RawNoteSearchBar.tsx     # Barra búsqueda dentro de la nota (modo texto, `isRawMode`)
│   │   ├── Sidebar/
│   │   │   ├── Sidebar.tsx              # Lista de notas, filtros, búsqueda, grupos/carpetas
│   │   │   ├── NoteGroupHeader.tsx      # Cabecera de grupo (nombre→vista de contenido del grupo; resto→colapsar)
│   │   │   ├── NoteFolderHeader.tsx     # Cabecera colapsable de carpeta (dentro de grupo) + FolderGlyph /
│   │   │   │                            #   FolderIcon / FolderListIcon (icono de una carpeta concreta)
│   │   │   ├── NoteSectionMap.tsx       # Secciones de la fila de nota: línea plegada → peek al hover → mapa
│   │   │   │                            #   abierto (patterns.md "Sidebar: item de nota"); + SectionCell.tsx
│   │   │   │                            #   (celda), NoteSectionFlip.tsx (FLIP entre filas), useSectionInk.ts,
│   │   │   │                            #   sectionPeekEngine.ts (timing del peek: un pointermove global)
│   │   │   ├── SectionTabsRow.tsx       # Fila de celdas de sección con scroll horizontal (ajuste "Scroll row"
│   │   │   │                            #   de la fila y del peek de grupo); + useOpenNoteSection.ts
│   │   │   ├── SidebarShell.tsx         # Aloja el Sidebar fijado (en el layout) o flotante (panel
│   │   │   │                            #   superpuesto + mini-vista); ver patterns.md "Sidebar flotante"
│   │   │   ├── MiniSidebar.tsx          # Mini-vista sin texto del sidebar (modo flotante)
│   │   │   ├── SidebarIdentity.tsx      # Pie: línea de identidad (inicial · usuario · almacenamiento/plan ⌄)
│   │   │   ├── SidebarFooterMenu.tsx    # Pie: menú ⋯ (sync sin plan · tema claro/oscuro · secciones · archivadas) + menú del plan
│   │   │   ├── sidebarAnchor.ts         # Anclas de contenido (data-sidebar-anchor) que mide el panel flotante
│   │   │   │                            #   + atributos de portal/superficie (data-sidebar-portal/-surface…)
│   │   │   └── useSidebarGroups.ts      # Hook: useMemo de lib/sidebarGroups.ts (agrupa/ordena por grupo→carpeta)
│   │   ├── ContentView/                 # Vista de contenido unificada (sustituye editor; patterns.md
│   │   │   │                            #   "Vista de contenido unificada"; lógica pura en lib/contentView.ts)
│   │   │   ├── ContentView.tsx          #   Cabecera (buscador + selector de orden, `noteflow:content-view-sort`) + estado (lugar, selección, multiselección, teclado, anchos de columna)
│   │   │   ├── PlacesRail.tsx           #   Columna 1: All / Favorites / grupos+carpetas / Ungrouped (+ Group; carpeta nueva desde el menú del grupo; rename, drop)
│   │   │   ├── NoteTimeline.tsx         #   Columna 2: notas (filas memo; solo la elegida despliega sus secciones en columna): por bloques de fecha o "In order" (cabeceras de grupo y subcabeceras de carpeta)
│   │   │   ├── SectionPreviewPane.tsx   #   Columna 3: contenido real de la sección, editable (solo lectura donde el editor tampoco escribe) + "Open in the editor"
│   │   │   └── SectionPaneEditor.tsx    #   Editor de la columna 3: el `Editor` real sin barra (markdown) o textarea (modo texto), mismos guardados que NoteEditor
│   │   ├── SelectionBar.tsx             # Barra flotante de acciones por lotes sobre notas (vista de contenido)
│   │   ├── TextContextMenu.tsx          # Menú de botón derecho sobre texto, en todas las ventanas (main.tsx)
│   │   ├── GroupContextMenu.tsx         # Menú contextual de grupo (sidebar + columna de lugares de la vista de contenido)
│   │   ├── FolderContextMenu.tsx        # Menú contextual de carpeta (ídem); clases comunes en contextMenuStyles.ts
│   │   ├── NoteOverview/
│   │   │   ├── NoteOverview.tsx         # Vista de nota (sustituye editor): el mapa de secciones con la
│   │   │   │                            #   vista previa dentro (bloque reticulado, lib/noteOverviewGrid.ts)
│   │   │   └── SectionCardContent.tsx   #   Cuerpo + pie de una tarjeta de sección (celda y preview)
│   │   ├── SectionPreview/              # Previsualización de sección reutilizable
│   │   │   ├── SectionHoverCard.tsx     #   Tarjeta de preview (hover y cerebro): celda de la vista de nota en apaisado
│   │   │   ├── previewSize.ts           #   Tamaño fijo 360×190 de la tarjeta + ancho capado en ventanas estrechas
│   │   │   ├── HoverPreviewProvider.tsx #   Provider + popover flotante de hover (sidebar/grupos/editor/IA);
│   │   │   │                            #     1 popover central, cierra con cualquier click (pointerdown global)
│   │   │   └── hoverPreviewContext.ts   #   Contexto + hook useSectionHoverPreview (archivo aparte: fast-refresh)
│   │   ├── AiPanel/                     # Panel de IA (Fase 3) — mitad izq. de la vista cerebro + chat del editor
│   │   │   ├── AiPanel.tsx              #   Contenedor con pestañas Chat / Related / Profile / ⚙ Settings
│   │   │   ├── ChatView.tsx             #   Chat streaming + selector de modelo + historial + citas + deshacer
│   │   │   │                            #     (variante compact/renderHeader/contextBar para el chat del editor)
│   │   │   ├── AiChatButton.tsx         #   Lengüeta del chat en la fila del título (su wrapper es el ancla del sidebar, aiChatAnchor.ts)
│   │   │   ├── AiChatSidebar.tsx        #   Chat flotante a la derecha del editor, bajo la cabecera (ai.md → Chat en el editor)
│   │   │   ├── aiChatTab.css            #   Estilos de la lengüeta del chat (reposo / abierta / respondiendo / ventana aparte)
│   │   │   ├── ChatContextBar.tsx       #   Barra "Contexto:" (sección / nota / todas las notas)
│   │   │   ├── AiChatWindowApp.tsx      #   Ventana de chat despegada (#ai-chat)
│   │   │   ├── RelatedView.tsx          #   "Related notes" por sección (movido aquí del cerebro)
│   │   │   ├── LlmConfigView.tsx        #   Fuente del asistente: selector NoteFlow AI | proveedor propio/IA local (+ baseUrl, key, modelo, test)
│   │   │   ├── ProfileFlow.tsx          #   Cuestionario por secciones (chips/tags/text/choice + archivos + enlaces) → genera nota de perfil
│   │   │   └── profileQuestions.ts      #   Esquema data-driven (PROFILE_SECTIONS: Professional/Personal/Your style/AI; proxy + binarias Big Five) + PROFILE_FIELDS + detectLocale()
│   │   ├── Brain/                       # Vista cerebro ("El Cerebro" Fase 2 — grafo de notas)
│   │   │   ├── BrainView.tsx            #   Split AiPanel | canvas (Fase 3); divisor redimensionable;
│   │   │   │                            #     ELIGE el render: 3D si se prefiere y hay WebGL POR HARDWARE,
│   │   │   │                            #     si no 2D (sin tocar la preferencia)
│   │   │   ├── useGpuAcceleration.ts    #   Sondeo WebGL (nombre del renderizador) + estado GPU de main; se
│   │   │   │                            #     repite al cambiar (lógica pura en src/lib/gpuRenderer.ts, testeada)
│   │   │   ├── GpuFallbackNotice.tsx    #   Aviso «Brain shown in 2D» + «Restart NoteFlow» (2D por falta de GPU)
│   │   │   ├── BrainScene.tsx           #   *** RENDER POR DEFECTO *** — cerebro 3D inmersivo
│   │   │   │                            #     (three.js: alambre + puntos con oclusión real, bloom, órbita,
│   │   │   │                            #     impulsos/ondas/latido; ver ai.md § Render 3D)
│   │   │   ├── brainLook.ts             #   BRAIN_LOOK: todos los números del aspecto 3D + presupuestos
│   │   │   ├── brainShaders.ts          #   GLSL del 3D (líneas, puntos, nodos, pasada final "grade")
│   │   │   ├── brainData.ts             #   Datos derivados del grafo para el 3D (rutas, fibras, foco; puro,
│   │   │   │                            #     sin three) — testeado
│   │   │   ├── brainBuffers.ts          #   Empaquetado compacto de segmentos de línea (44 B) — testeado
│   │   │   ├── brainMesh.ts             #   Malla 3D del cerebro, de forma FIJA (cerebro levantado por perfiles
│   │   │   │                            #     medidos + giros/surcos como geometría + entramado interior +
│   │   │   │                            #     cerebelo + tronco; pesos por arista/vértice; rutas A*). Singleton
│   │   │   │                            #     de sesión (getBrainMesh) — testeado (ver ai.md § Vista cerebro)
│   │   │   ├── assignVertices.ts        #   Asigna cada nodo del grafo a un vértice de la malla 3D (notas en la
│   │   │   │                            #     corteza, grupos repartidos, perfil de IA en el núcleo) — testeado
│   │   │   ├── BrainCanvas.tsx          #   2D «Constelación» (elegido, sin WebGL o WebGL por software): cámara, bucle de dos
│   │   │   │                            #     capas, hover, leyenda/buscador/zoom, brainSceneHandle para la vista de agentes
│   │   │   ├── brainCanvasDraw.ts       #   Dibujo del 2D (capa fija + capa animada), puro sobre un contexto 2D
│   │   │   ├── useBrainGraph.ts         #   Modelo compartido: nodos (grupo/carpeta/nota/sección; `centered` en el
│   │   │   │                            #     grupo del perfil de IA, `groupId` en lo que cuelga de un grupo)
│   │   │   │                            #     + 2 capas de aristas — testeado
│   │   │   ├── useForceLayout.ts        #   Disposición del 2D: d3-force precalculado y estable entre modelos — testeado
│   │   │   ├── brainColors.ts           #   Resuelve color de nodo → RGB: CSS var del tema o hex libre
│   │   │   │                            #   (readColor; lo usan 2D y 3D)
│   │   │   ├── BrainNodePreview.tsx     #   Tarjeta de preview (SectionHoverCard) clicable al pulsar un nodo nota/sección (click→navega)
│   │   │   ├── brainSceneHandle.ts      #   API de la escena 3D para lo que se dibuja encima (proyectar nodo/núcleo,
│   │   │   │                            #     desplazar la vista, onda) — sin re-render
│   │   │   └── agents/                  #   Vista de agentes sobre el cerebro (solo con tareas con agentes activadas):
│   │   │                                #     ganglios, columna de tareas, ficha, consola, sinapsis (canvas + arco),
│   │   │                                #     ancho estrecho — `.agents/context/agent-tasks/agents-view.md` § "Tareas con agentes: la vista de agentes"
│   │   ├── NoteCard/                    # Tarjeta de nota en sidebar
│   │   ├── TitleBar.tsx                 # Barra de título personalizada (frameless);
│   │   │                                #   el ⚙ abre la ventana de Ajustes (SettingsModal)
│   │   ├── SyncStatusButton.tsx         # Botón ☁ de la titlebar + tarjeta de estado al hover
│   │   ├── useActiveSyncStatus.ts       # Hook: status del backend activo (sync:get-active-status) + push-state; titlebar y Ajustes → Sync
│   │   ├── syncStatusText.ts            # Etiqueta del estado de sync + "hace x min" (i18n), compartido titlebar/Ajustes
│   │   ├── OriginChoiceDialog.tsx       # Diálogo "tus notas vienen de otro remoto" (fusionar / solo las del
│   │   │                                #   remoto / cancelar), por backend; lo monta TitleBar — ver sync.md
│   │   ├── Settings/                    # Ventana de Ajustes unificada (overlay split nav+contenido)
│   │   │   ├── SettingsModal.tsx        #   Contenedor: nav izquierda + panel derecho según sección
│   │   │   ├── GeneralPanel.tsx         #   Idioma + sección Activity (ActivitySummary.tsx) + IA local (toggle/reindex) + perfil + skill del CLI
│   │   │   ├── AppearancePanel.tsx      #   Tema/fuente/acento/colores del editor/escala + preview
│   │   │   ├── EditorPanel.tsx          #   Font size / fuente / ancho / índice / tareas marcadas al final / qué abre el clic en una nota
│   │   │   ├── TemplatesPanel.tsx       #   Plantillas de nota (listar/usar/renombrar/borrar)
│   │   │   ├── StartupPanel.tsx         #   Autostart + stickies al arrancar
│   │   │   ├── SyncPanel.tsx            #   Enrutado de vistas: elección inicial / vista general del backend activo / detalle
│   │   │   ├── SyncOverview.tsx         #   Vista general con backend activo: tarjeta de estado + mapa, lista de datos, otros proveedores, pie
│   │   │   ├── SyncMap.tsx              #   Mapa de sync informativo (role=img; lógica pura en src/lib/syncOverview.ts)
│   │   │   ├── SyncOriginNotices.tsx    #   Origen del dir de notas: aviso "Choose…" bajo la tarjeta de estado + acceso a las copias locales (fila / línea)
│   │   │   ├── GitHubSync.tsx           #   GitHub: setup (device flow), vista general y fila "Paused" (en la de Cloud); estado en useGitHubSync.ts
│   │   │   ├── CliConnectRow.tsx        #   Fila "noteflow CLI" (Cloud: código; GitHub: copia del token); estado en useCliConnect.ts
│   │   │   ├── CloudPanel.tsx           #   NoteFlow Cloud (cifrado, suscripción): vista general si está activo, si no el detalle — ver monetization.md
│   │   │   ├── AccountPanel.tsx         #   Cuenta NoteFlow (OTP, entitlements) — ver monetization.md
│   │   │   ├── AiPanel.tsx              #   Proveedor del LLM (LlmConfigView embebido) + "Your notes and AI" (IA local, perfil, autocompletado, skill del CLI; filas de notesRows.tsx)
│   │   │   ├── DataPanel.tsx            #   Export/Import (lanza ExportImportModal) + dir de notas
│   │   │   ├── AgentsPanel.tsx          #   Tareas con agentes: interruptor + opciones (filas de agentRows.tsx; "Other computers" en AgentRemoteRows.tsx)
│   │   │   ├── ShortcutsPanel.tsx       #   Lista de atajos (fuente de verdad de los atajos)
│   │   │   ├── TutorialPanel.tsx        #   Tutorial: "Play full tour" + tarjeta por diapositiva del tour
│   │   │   └── AboutPanel.tsx           #   Versión (app:get-version) + check/instalar updates (en la Store, solo un aviso: app:get-distribution) + repo
│   │   ├── CommandPalette/             # Paleta de comandos
│   │   ├── WhatsNew/                   # Tour "What's new" (popup de arranque + Ajustes → Tutorial) — ver patterns.md
│   │   │   ├── whatsNewSlides.ts       #   Las diapositivas (datos: id, since, icono, acento, atajos) — ampliar aquí
│   │   │   ├── whatsNewMedia.ts        #   Clips src/assets/whats-new/<id>[.<lang>].webm vía import.meta.glob
│   │   │   ├── SlideVisual.tsx         #   Marco de ventana + <video> / fallback animado + chips de atajos
│   │   │   ├── WhatsNewTour.tsx        #   El modal (navegación, animaciones, foco, marcado como visto)
│   │   │   └── WhatsNewHost.tsx        #   Montado en MainApp: disparo de arranque + render del tour
│   │   ├── LinkedNote/                 # Notas vinculadas (archivo de texto externo) — ver `.agents/context/notes/linked.md` § "Notas vinculadas"
│   │   │   ├── LinkedNotesHost.tsx     #   (ventana principal) selector "Link file…", aviso del 1er vínculo,
│   │   │   │                           #   drop de archivos (no imágenes) desde el SO (captura), re-chequeo al enfocar
│   │   │   ├── LinkedNoteHeader.tsx    #   Cabecera en el editor (ruta, estado, acciones, banner de conflicto) +
│   │   │   │                           #   LinkedNoteCompactBar (sticky)
│   │   │   ├── LinkedConflictModal.tsx #   "Compare…": diff lado a lado + resultado combinado editable
│   │   │   ├── LinkedFileIcon.tsx      #   Icono por tipo (FileSymlink = Markdown, FileCode = texto plano)
│   │   │   └── linkedActions.ts        #   requestLinkFile (evento), tono del estado, helpers de ruta/drop
│   │   ├── VersionHistory/             # Panel "Version history" de una sección (NoteFlow Cloud) — ver patterns.md
│   │   │   ├── VersionHistoryPanel.tsx #   Modal: línea de tiempo por días, Cambios | Vista previa, Copiar /
│   │   │   │                           #   Restaurar como sección nueva / Restaurar esta versión, estados sin Cloud
│   │   │   ├── VersionHistoryParts.tsx #   Piezas de presentación (filas, diff, diálogo de captura fallida)
│   │   │   └── versionHistoryUi.ts     #   Clases compartidas (solo tokens del tema)
│   │   ├── Drawing/                    # Lienzo de los bloques de dibujo (Excalidraw) — ver `.agents/context/editor/drawing.md` § "Bloque de dibujo"
│   │   │   ├── DrawingOverlayHost.tsx  #   Montado en MainApp (no sticky) y SectionWindowApp: pinta la sesión de drawingEditorStore, React.lazy
│   │   │   ├── DrawingOverlay.tsx      #   (chunk perezoso) <Excalidraw> con idioma/tema de NoteFlow, UI recortada; Hecho solo escribe si cambió
│   │   │   └── drawing.css             #   Tokens de Excalidraw → tema activo + disparadores ocultos
│   │   ├── ConfirmModal.tsx            # Modal de confirmación genérico (`hideCancel` = solo informativo)
│   │   ├── EncryptionModal.tsx         # Modal cifrar/descifrar notas
│   │   ├── ExportImportModal.tsx       # Modal exportar/importar notas (flujo, lanzado desde DataPanel)
│   │   ├── StickyApp.tsx               # Ventana sticky flotante (fold/unfold)
│   │   ├── Sticky/                     # StickyPill (plegada), stickyHooks (hover, foco, opacidad, arrastre), measurePill, sticky.css
│   │   └── SectionWindowApp.tsx        # Ventana "Open in new window": solo-editor de una nota/sección
│   ├── lib/
│   │   ├── noteUtils.ts          # parseNoteFolder, serializeNoteFolder, buildNoteWritePayload,
│   │   │                         #   noteFingerprint, noteDirname, extractTags, default title…
│   │   ├── cryptoUtils.ts        # Cifrado AES-256-GCM + PBKDF2 (WebCrypto)
│   │   ├── alarmUtils.ts         # Recolección de alarmas/deadlines (líneas de tarea, también indentadas) — testeado
│   │   ├── paneUtils.ts          # Modelo puro de paneles del split (abrir/cerrar/reordenar/enfocar) — testeado
│   │   ├── noteDragOut.ts        # Puro: sección en que se abre una nota + ¿dragend fuera de la ventana? — testeado
│   │   ├── archivedNotes.ts      # Notas que main movió al archivo local (`notes-archived`): cuáles salen del
│   │   │                         #   store y dónde queda el editor (puro; solo memoria, nunca borra) — testeado
│   │   ├── tocUtils.ts           # Lógica pura del índice flotante del editor (entradas, activo) — testeado
│   │   ├── folderIcons.ts        # Set curado de iconos de carpeta (clave estable → icono lucide) +
│   │   │                         #   resolveFolderIcon — testeado
│   │   ├── miniSidebar.ts        # Lógica pura del sidebar flotante (filas de la mini-vista, ventana,
│   │   │                         #   ancla/posición del panel, reglas de visibilidad compartidas) — testeado
│   │   ├── keyedQueue.ts         # Cola serial por clave (escrituras de una nota en orden) — testeada
│   │   ├── linkedNotes.ts        # Notas vinculadas en el renderer: wire → nota, Markdown vs texto plano
│   │   │                         #   (isPlainTextLinked, sectionShowsRaw), ruta → vinculada (findLinkedNoteByPath),
│   │   │                         #   decisión de recarga (apply/adopt/keep/conflict), URL `nflinked:` de
│   │   │                         #   imágenes, bloque de código al copiar texto plano — testeado
│   │   ├── linkedMarkdown.ts     # Conservar el fuente de los bloques no editados al guardar una vinculada
│   │   │                         #   (preserveUnchangedBlocks) — testeado
│   │   ├── syncStatus.ts         # Estado mostrado por el botón de sync (prioridades) + edad relativa — testeado
│   │   ├── externalContentSync.ts # Contenido externo en un editor abierto: eco propio (outbox) / aplicar /
│   │   │                         #   fusionar con lo tecleado — testeado; ver patterns.md "Sync de contenido externo"
│   │   ├── contentMerge.ts       # La fusión de una sección en el renderer: mergeSectionText de electron/sectionMerge.ts
│   │   │                         #   con las marcas en el idioma de la UI, en la forma del editor; rebase de guardados — testeado
│   │   ├── encryptedSession.ts   # Re-descifrado con la contraseña de sesión tras recargar + guarda
│   │   │                         #   anti-borrado de escrituras de notas cifradas — testeado
│   │   ├── sectionUtils.ts       # Operaciones puras sobre la lista de secciones (patch/move/duplicate/restore)
│   │   ├── versionHistory.ts     # Historial de versiones: agrupado por días, horas escrita → reemplazada,
│   │   │                         #   diff por líneas, nombre de la sección restaurada, estado del panel,
│   │   │                         #   plan tras la captura — testeado
│   │   ├── sectionRestore.ts     # Marca de "restauración forzada" por ventana: el editor aplica la versión
│   │   │                         #   como sustitución exacta y un paso propio de Ctrl+Z (ver patterns.md) — testeado
│   │   ├── sectionMap.ts         # Mapa de secciones del editor: simulación del wrap/plegado, lado de caída
│   │   │                         #   al reordenar, contraste de la tinta — testeado
│   │   ├── sectionPeek.ts        # Despliegue de la fila del sidebar: posición junto a la lista y triángulo
│   │   │                         #   de paso (menu-aim) — testeado
│   │   ├── sectionInk.ts         # resolveSectionInk: tinta legible sobre un color de sección sólido (lee las
│   │   │                         #   vars del tema; mapa del editor + vista de nota)
│   │   ├── noteOverviewGrid.ts   # Vista de nota: columnas por ancho, filas justificadas, foco por flechas,
│   │   │                         #   pie de tarjeta (tareas/palabras), recorte del preview — testeado
│   │   ├── activitySummary.ts    # Ajustes → General → Activity: totales (notas/secciones/palabras/tareas) y
│   │   │                         #   notas más tocadas en 28 días (log por dispositivo ∪ updated ∪ created) — testeado
│   │   ├── contentView.ts        # Vista de contenido: lugares (all/fav/none/g:/f:), filtro por lugar y archivadas,
│   │   │                         #   bloques por fecha, orden "In order" (= el del sidebar; buildNoteList), ruta de la fila,
│   │   │                         #   selección (sin autoselección) y rango — testeado
│   │   ├── sidebarGroups.ts      # Modelo de la lista del sidebar: orden base (created desc) + agrupado
│   │   │                         #   grupo→carpeta con noteOrder (buildSidebarItems) — testeado vía contentView
│   │   ├── aiAutocomplete.ts     # Reglas puras del autocompletado con IA en el renderer (pausa, contexto mínimo,
│   │   │                         #   cuándo pedir, recorte al teclear) — testeado
│   │   ├── aiGroup.ts            # AI_GROUP_NAME ('IA Generated', el grupo fijo del perfil de IA) + isAiGroupName
│   │   │                         #   (lo leen ProfileFlow y el grafo del cerebro)
│   │   ├── searchUtils.ts        # Helpers de búsqueda (normalización, matching)
│   │   ├── keyScope.ts           # OWN_KEYS_PROPS/ownsKeys: campos que los atajos globales (capture) respetan;
│   │   │                         #   claimKeys(): una superficie a ventana completa (lienzo de dibujo) se queda todo el teclado
│   │   ├── tagColors.ts          # getTagColor — color por nombre de tag (8 vars del tema o hex libre);
│   │   │                         #   normalizeGroupColor (validación) y colorChannels (TODO render de
│   │   │                         #   color de grupo/sección debe pasar por él, no interpolar `var(...)`)
│   │   ├── markdownHtml.ts       # Conversión markdown↔HTML (htmlFromMarkdown/htmlToMarkdown);
│   │   │                         #   usado por el editor TipTap, los previews (vista de nota, tarjeta de preview, panel de la vista de contenido) y el chat IA — testeado
│   │   ├── markdownInline.ts     # Hoja compartida: inlineToHtml, escapeHtml, anotaciones de tarea 📅⏰🔺 y el marcador 🤖 de tareas para agentes
│   │   ├── agentTasks.ts         # Tareas para agentes: espejo de electron/agentTasks.ts (mismo texto) — ver note-format.md
│   │   ├── agentTaskNodes.ts     #   …en el documento del editor: ítems marcados, ids del documento y que un pegar no duplique un id — testeado
│   │   ├── agentTaskUi.ts        #   …decisiones de la interfaz (qué hace el chip, acciones del informe por estado, hechos, descarte, qué tarea se puede enviar) — testeado
│   │   ├── agentPrompt.ts        #   …el prompt que se copia para un agente (con tareas / solo texto, en el idioma de la app) — testeado
│   │   ├── agentSend.ts          #   …enviar desde el documento del editor: recuento de la barra de cola, selección → { tareas, contexto }, encolar en una transacción — testeado
│   │   ├── agentSelectionPlacement.ts #   …dónde va la píldora "enviar a un agente" de una selección — testeado
│   │   ├── kanban.ts             # Tableros kanban en la nota: modelo + md↔datos↔HTML (ver patterns.md) — testeado
│   │   ├── kanbanOps.ts          #   transformaciones puras del tablero (columnas, tarjetas, columna done,
│   │   │                         #   conversión con listas de tareas) — testeado
│   │   ├── kanbanSearch.ts       #   búsqueda en nota dentro de tableros (conteo + resaltado) — testeado
│   │   ├── tableData.ts          # Tablas sobre string[][]: números, orden, resumen, copiar md/TSV, parsear
│   │   │                         #   TSV/CSV pegado, detector de TSV (ver patterns.md) — testeado
│   │   ├── tableControls.ts      # Controles de tabla (puro): geometría de asas/«+», destino al arrastrar,
│   │   │                         #   posición y entradas de los menús (ver patterns.md) — testeado
│   │   ├── tableShortcuts.ts     # Acordes de los atajos de tabla por plataforma (keymap + Ajustes) — testeado
│   │   ├── tablePaste.ts         # Decisiones de pegado (¿copia de ProseMirror?, ¿rango de hoja de cálculo?,
│   │   │                         #   ¿imagen de una tabla?) — testeado
│   │   ├── textContextMenu.ts    # Menú de texto (botón derecho): qué ofrece (puro) — testeado
│   │   ├── textCommands.ts       #   sobre qué actúa y cómo ejecuta cada acción (DOM)
│   │   ├── imagePaste.ts         # Imagen copiada: ¿se pega el fichero, el HTML o ambos? — testeado
│   │   ├── listItemMove.ts       # Mover ítems de lista con su subárbol (drag de tareas, Alt+↑/↓, marcadas
│   │   │                         #   al final, slash) como transacciones ProseMirror — testeado
│   │   ├── whatsNew.ts           # Lógica pura del tour "What's new" (qué mostrar, saneo, media) — testeado
│   │   ├── snippets.ts           # Fragmentos: variables {date:FORMATO}, tokenizador de formato estilo
│   │   │                         #   moment, sugerencias y operaciones de lista — testeado (ver patterns.md)
│   │   ├── drawing/              # Bloque de dibujo: drawingBlock.ts (formato en la nota: parse/serialize de las
│   │   │                         #   variantes mermaid / excalidraw, md↔HTML, drawingText; puro, sin Excalidraw —
│   │   │                         #   testeado, ver note-format.md), excalidrawAssets.ts (ruta de fuentes +
│   │   │                         #   loadExcalidraw, la única puerta al paquete), drawingScene.ts (restore, Mermaid →
│   │   │                         #   escena, escena → SVG; imports dinámicos), drawingPreview.ts (vista previa cacheada +
│   │   │                         #   registro de fuentes), excalidrawFontFaces.ts (GENERADO: scripts/gen-excalidraw-font-faces.cjs),
│   │   │                         #   drawingCollapse.ts (el dibujo como texto: búsqueda, recuentos, tags — espejo en
│   │   │                         #   electron/drawingText.ts) y drawingReplace.ts (guardar un dibujo en el markdown por identidad)
│   │   └── themes.ts             # Definición de los 14 temas (CSS vars)
│   ├── i18n/                     # Sistema i18n propio (EN/ES, sin deps): en/ = fuente de verdad
│   │                            #   del tipo Messages, es/ forzado a paridad; format.ts (tf/plural),
│   │                            #   resolveLang/getMessages, hook useT(). Namespaces por área
│   │                            #   (common, settings, sidebar, shell, editor, palette, aiPanel, brain…).
│   │                            #   Constantes de módulo con labels → factories getXxx(t) (SlashCommands,
│   │                            #   profileQuestions, chatSuggestions, comandos de CommandPalette).
│   │                            #   Fechas: dateLocale.ts (Lang→Locale de date-fns) + formatDate.ts
│   │                            #   (wrapper de format() que lee dateLocale del languageStore; el locale
│   │                            #   solo da los NOMBRES de mes: el ORDEN lo da el patrón, así que en la UI
│   │                            #   se usa formatDateStyle(d, 'dayMonth'|'dayMonthTime'|'date'|'dateTime')
│   │                            #   con los patrones por idioma de common.dateFormats — "Nov 20" / "20 nov" —
│   │                            #   y nunca un 'MMM d' literal). sectionNames.ts: nombres que la app da a
│   │                            #   las secciones que crea ("Note"/"Nota", "New"/"Nueva"), en el idioma
│   │                            #   del momento; las existentes no se renombran.
│   │                            #   electron/i18n.ts es un espejo autónomo del proceso main (tray,
│   │                            #   notificaciones y títulos de diálogos nativos; no comparte módulo
│   │                            #   con src/), resuelto en call-time desde settings.json (mainMessages())
│   └── types/
│       └── index.ts             # Tipos TS + declaración global window.noteflow
├── supabase/              # Backend de la cuenta NoteFlow (Fase 4): migrations/*.sql + README
│                          #   del operador (crear proyecto, plantilla OTP) — ver monetization.md
├── dist-electron/         # Output compilado de electron/ (COMMITEADO — incluir en commits)
├── docs/                  # Web de marketing (proyecto Astro independiente, npm propio) — ver release.md
├── release/               # Output de electron-builder (gitignored)
├── PKGBUILD               # Paquete Arch (electron del sistema, NOTEFLOW_NATIVE) — ROTO/no soportado, ver release.md
└── .github/workflows/
    ├── release.yml        # CI/CD: build matrix (win+linux+mac) + release al pushear un tag
    ├── update-e2e.yml     # E2E del updater sobre builds empaquetadas (manual, antes de publicar)
    ├── ci.yml             # npm test y check:dist-electron (main y PRs)
    └── pages.yml          # Web Astro de docs/ → GitHub Pages (push a main)
```

## Arquitectura IPC (Electron)

El renderer NO tiene acceso a Node.js. Toda operación de sistema pasa por IPC:

```
Renderer (React)
  └─ window.noteflow.*         ← expuesto por preload.ts
       └─ ipcRenderer.invoke()/send()/sendSync()
            └─ ipcMain.handle()/on()  ← definido en main.ts
```

Excepción sin IPC: `window.noteflow.setUiZoom(factor)` llama a `webFrame.setZoomFactor` dentro del
propio preload (zoom nativo del "UI text size", ver `patterns.md` → "UI text size").

## Handlers IPC (fuente de verdad: `electron/main.ts` + `electron/preload.ts`)

| Canal | Tipo | Descripción |
|---|---|---|
| `fs:read-all-notes` | handle | Lee TODAS las carpetas de nota en una llamada → `NoteDirRecord[]` (`{dir,path,noteMd,sections:[{file,content}]}`; batch, con reintentos —6 × 800 ms si el listado sale vacío, por el `readdir` vacío transitorio de Windows—, salvo cuando el archivo local acaba de dejar el dir sin notas: `notesDirEmptiedByArchive`, que se limpia cuando un guardado o un pull escriben una nota o un listado vuelve a encontrar alguna; ver `sync.md` "Archivo local") |
| `fs:read-note-dir` | handle | Lee UNA carpeta de nota → `NoteDirRecord \| null` (usado por syncNote) |
| `fs:write-note` | handle | Escritura multi-archivo de una carpeta: `{dir, files, deleteFiles, expectNoteMd?, expectFiles?}` (note.md primero) + 1 broadcast + schedulePush por archivo + scheduleIndex. Escritura condicionada (no escribe nada → `{ok: false, changed: true}`): con `expectNoteMd` (notas cifradas) si el `note.md` del disco es otro; con `expectFiles` (notas sin cifrar: fichero → texto esperado) si alguno de esos ficheros tiene otro texto. Registra lo escrito para que el watcher reconozca su eco por contenido (`ownNoteWrites`) |
| `fs:delete-note` | handle | Borra la carpeta entera (rmSync recursivo) + broadcast + scheduleDeleteDir en GitHub |
| `fs:notes-dir` | handle | Devuelve ruta del dir de notas |
| `linked:list` / `linked:get` | handle | Notas vinculadas (archivos de texto externos: Markdown o texto plano; ver `.agents/context/notes/linked.md` § "Notas vinculadas") → `LinkedNoteWire[]` / una por id o ruta (`null` = no vinculada): metadatos del registro (`isRawMode` siempre `true` si no es Markdown) + `status` (`checking`/`ok`/`missing`/`readonly`/`error` —`tooLarge`/`invalidUtf8`/`binary`/`loneCr`/`unreadable`—; `checking` = aún sin leer desde el arranque) + cuerpo (del disco, o de la caché si no se puede leer todavía) + `hash` + `draft?` (cambios sin escribir guardados en userData). Toda lectura del archivo en main es asíncrona |
| `linked:pick-files` | handle | `{multi, markdown?}` → selector nativo con filtros "All files" y "Markdown" ("All files" primero; "Markdown" primero con `markdown: true`, al localizar una vinculada Markdown), multiselección o uno para "Volver a localizar…" → rutas, que quedan **concedidas** para vincular (`grantLinkPaths`: un solo uso, 5 min) |
| `linked:grant-drop` | on (preload→main) | `(paths)` → concede las rutas de un drop **real** desde el SO. Lo envía el propio preload (listener `drop` en captura, solo `isTrusted`, rutas de `webUtils.getPathForFile`); no está en `window.noteflow`, la página no puede llamarlo |
| `linked:link` | handle | `(paths)` → `{linked, existing, errors}`: valida (ruta absoluta —si no `invalidPath`—, **concedida** por el selector o un drop real —si no `notGranted`; la concesión se consume—, existe, es archivo, fuera del dir de notas, y es **texto**: sin byte NUL —si no `binary`— y UTF-8 válido —si no `invalidUtf8`—; entero si cabe en 2 MB, si no sus primeros 8 KB), deduplica por ruta normalizada (sin distinguir mayúsculas en Windows/macOS) y devuelve la existente en vez de duplicar. Una ruta que el usuario no eligió no entra nunca, aunque la pida el renderer (ver `.agents/context/notes/linked.md` § "Notas vinculadas" → "Solo rutas concedidas") |
| `linked:relocate` | handle | `(id, newPath)` → `newPath` concedido como en `linked:link` (si no `notGranted`); reapunta el vínculo conservando título/grupo/favorito… y el borrador de cambios sin escribir (que contra el archivo nuevo sale como conflicto) (`alreadyLinked` si otra nota ya usa esa ruta) |
| `linked:unlink` | handle | Quita la nota del registro, su caché, su borrador y su sitio en el orden local. **Nunca toca el archivo** |
| `linked:update-meta` | handle | `(id, patch)` → título-alias, group/folder, favorited, archived, isRawMode (sin efecto en texto plano: siempre Modo texto), aiHidden (solo registro local) |
| `linked:write` | handle | `(id, body, baseHash)` → escribe el cuerpo SOLO si el disco tiene `baseHash` (si no: `{ok:false, reason:'conflict', disk}`); atómico (el tmp se borra ante cualquier fallo), conserva BOM/EOL/salto final/frontmatter (este solo en Markdown); la ruta sale del registro (nunca del renderer); borra el borrador solo si escribe su mismo contenido; si la nota se desvinculó mientras tanto no recrea su caché |
| `linked:set-draft` | handle | `(id, {body, baseHash} \| null)` → guarda/borra el borrador de cambios sin escribir (`userData/linked-notes-cache/<id>.draft.json`). Nunca escribe en el `.md` |
| `linked:asset-data-uri` | handle | `(id, src)` → una imagen con ruta relativa de una nota vinculada **Markdown** como data URI (`null` si la nota no es Markdown, si no es imagen, no es relativa al `.md` registrado, no aparece como imagen en el cuerpo de esa nota, falta o pasa de 10 MB). Para copiar la nota a una nota normal (Duplicate, "Save as template") |
| `linked:save-asset` | handle | `(id, name, mime, bytes)` → copia una imagen a `assets/` junto al `.md` → `{relPath}` (`{ok:false, error:'notMarkdown'}` si la nota no es Markdown) |
| `linked:show-in-folder` | handle | `shell.showItemInFolder` del archivo (o abre su carpeta si falta) |
| `linked:recheck` | handle | Re-lee (async) todos los vinculados (al enfocar la ventana): estado y contenido; emite lo que cambie y resuelve al terminar (el renderer re-sincroniza entonces las notas con cambios sin escribir) |
| `linked:take-open-requests` | handle | "Abrir con NoteFlow": → `{ids, errors}` de los archivos que main recibió del SO (argv / `second-instance` / `open-file`), concedió y vinculó él mismo como **temporales** (`transient`); los entrega una vez y vacía la cola. Solo la ventana principal (otra recibe `{ids: [], errors: []}`). No acepta rutas: el renderer nunca puede pedir vincular nada por aquí |
| `linked:open-requested` | event (main→ventana principal) | Hay archivos abiertos desde el SO en la cola: el renderer los toma con `linked:take-open-requests` (también lo hace al montar, tras la primera `loadNotes`) |
| `linked:keep` | handle | `(id)` → "Keep in NoteFlow": una vinculada temporal pasa a permanente (quita `transient` del registro, broadcast, se indexa) → wire (`null` si no existe) |
| `linked:discard-transient` | handle | `(id)` → `{discarded}`: la ventana principal cerró una temporal; main la desvincula (nunca toca el archivo) solo si sigue temporal, **no tiene borrador** y **ninguna sticky ni ventana de sección la muestra**; en la cola de la nota. Solo la ventana principal |
| `linked:transient-released` | event (main→ventana principal) | `(noteId)`: una sticky o ventana de sección que mostraba esa temporal se cerró (o la de sección pasó a otra nota): la ventana principal re-evalúa si descartarla |
| esquema `nflinked:` | protocol | `nflinked://n/<id>/<src>` (privilegios `standard` + `secure`, sin fetch) sirve SOLO archivos de imagen cuya ruta es relativa a la carpeta del `.md` de una nota vinculada Markdown (nunca para texto plano); puede subir de carpeta (`../img/x.png`). Rechaza esquemas, unidades, rutas absolutas/UNC, `:` y NUL, antes y después de decodificar `%xx` (previews y NodeView de imagen) |
| `app:open-notes-folder` | handle | Abre la carpeta en el explorador |
| `app:choose-notes-dir` | handle | Diálogo para elegir carpeta |
| `app:get-login-item` / `app:set-login-item` | handle | Autostart al login (gestiona `.desktop` propio en Linux). **Versión Store** (`IS_STORE_BUILD`, ver `release.md` § Microsoft Store): `get` → siempre `{openAtLogin:false}`, `set` → `{ok:false}` sin escribir `settings.json` |
| `app:get-version` | handle | Versión actual de la app (`app.getVersion()`) — la usa el panel About |
| `app:get-distribution` | handle | `'store' \| 'direct'`: `'store'` si corre desde el paquete MSIX de la Microsoft Store (`process.windowsStore`). Lo usan Ajustes → About (updates), Startup (autostart), General (skill del CLI) y Sync (`useCliConnect` / `CliConnectRow`) para mostrar una explicación en vez de controles que ahí no funcionan |
| `app:check-update` | handle | Consulta la última release en la API de GitHub → `{hasUpdate, latestVersion?, downloadUrl?, error?}` (`error: true` = el chequeo falló, no "al día"). **Versión Store** (`IS_STORE_BUILD`, ver `release.md` § Microsoft Store): cortocircuita a `{hasUpdate:false}` sin consultar |
| `app:download-and-install` | handle | Descarga el instalador (allowlist de hosts) e instala; emite progreso. **Versión Store** (`IS_STORE_BUILD`, ver `release.md` § Microsoft Store): se niega (`{success:false}`) sin descargar |
| `app:open-url` | handle | Abre URL externa (solo https, validada) |
| `feedback:send` | handle | Formulario "Send feedback" de Ajustes → About: `{kind: 'bug'\|'suggestion'\|'other', message, contact?, includeDiagnostics}` → `{ok:true} \| {ok:false, reason:'invalid'\|'network'\|'server'}`. Main revalida (`feedbackLogic.ts`), añade él mismo el diagnóstico (versión de la app, `process.platform` + arch, `process.getSystemVersion()`, idioma de la UI; no el locale del SO, que lleva la región) **solo** si `includeDiagnostics`, y hace `POST /rest/v1/feedback` (`Prefer: return=minimal`, timeout 15 s) con el access token si hay sesión — si no hay, el llavero está bloqueado o la petición con token se rechaza (401/403), se envía **anónimo** (solo `apikey`; solo un 401 invalida el token, contrato de `account.invalidateAccessToken`). El checkbox de diagnóstico de la UI es opt-in (desmarcado por defecto); lo recoge la política de privacidad de la web (§ 8 Feedback). No exige cuenta. Tabla y RLS en `supabase/migrations/0015_feedback.sql` |
| `settings:get-theme` / `settings:set-theme` | on (sync/async) | Tema en settings.json (sendSync para leer) — hoy es dual-write legacy: la fuente sincronizada del tema es `ui-settings.json` |
| `ui-settings:get` / `ui-settings:set` | on (sync) / handle | Apariencia + ajustes del editor SINCRONIZADOS → `ui-settings.json` (dir de notas). `get` es sendSync (initTheme lo necesita antes del primer paint); `set` recibe un patch PARCIAL que main mergea sobre el fichero (saneador puro en `electron/uiSettings.ts`, con tests), hace broadcast `notes-updated` y `schedulePush` (escritura+push en `writeUiSettingsPatch`, que comparte con el interruptor de tareas con agentes). La escala de UI y el idioma quedan fuera (por dispositivo). El interruptor `agentTasks.enabled` también vive aquí, pero el renderer lo lee y escribe por `agent-tasks:*` (abajo) |
| `settings:get-language` / `settings:set-language` | on (sync/async) | Idioma UI (`'system'\|'en'\|'es'`) en settings.json; el setter persiste, refresca el tray y hace broadcast `language-changed` a todas las ventanas (cambio en caliente) |
| `settings:get-ui-state` / `settings:set-ui-state` | handle | Estado UI (nota/sección activa, grupos y carpetas colapsados) |
| `settings:get-startup-stickies` / `settings:set-startup-stickies` | handle | Stickies que se abren al arrancar |
| `agent-tasks:open-session` | handle | `(dirOrPath, id)` → `{ok: true} \| {ok: false, code: 'no_session' \| 'open_failed'}` — abre en Claude Desktop la sesión desde la que se empezó la tarea (*Open in Claude* del informe). **El renderer solo nombra la nota y la tarea**: main lee el bloque de `agent.md` en disco (contenido de disco/sync: no fiable), exige un `desktopSession` que cumpla `AGENT_DESKTOP_SESSION_RE` y que `machine` sea **este** equipo (`agentDesktopSessionHere`), construye él el enlace `claude://code/continue?session=<id>` (`agentTasksFile.agentSessionLink`) y lo abre con `shell.openExternal`. `no_session` = no hay sesión válida de este equipo (o nota cifrada / ruta inválida); `open_failed` = el SO no lo abrió (Claude Desktop no instalado). Funciona con la función apagada (solo abre una vista de otra app). `app:open-url` sigue solo para https. `.agents/context/agent-tasks/ui.md` § "Tareas con agentes: interfaz" |
| `agent-tasks:read` | handle | `(dirOrPath)` → `{blocks: AgentBlock[], discardable: string[], host: string}` — `host` = `os.hostname()` de este equipo (lo que el CLI escribe en `machine`: el informe solo ofrece *Open in Claude* para una tarea empezada aquí). Los bloques del `agent.md` de la nota (`AgentBlock = {id, meta: Record<string,string>, body}`; `[]` sin fichero, con una nota cifrada o con una ruta inválida) y los ids de los bloques `done`/`failed` más viejos que `agentTasks.discardAfterDays` (por el estado de **la línea de la tarea en disco**, o el del bloque si ninguna línea lleva ese id; el renderer comprueba además la línea que tiene en memoria antes de actuar). `dirOrPath` = nombre de la carpeta o `note.filePath`; se valida como carpeta de nota (`ensureSafeDirname`, nunca una nota vinculada). Tareas para agentes: `.agents/context/agent-tasks/format.md` § "En la app de escritorio" |
| `agent-tasks:dismiss` | handle | `(dirOrPath, id)` → `{ok, removed, busy?, error?}` — quita **un** bloque (y el fichero con el último) y lo **guarda en memoria** de main (`dismissedBlocks`, para devolverlo si un `Ctrl+Z` trae el marcador de vuelta: ver `agent-tasks:reconcile`). **No toca ninguna sección**: el marcador `🤖` lo quita antes el renderer. Sube el fichero / borra el remoto (condicionado, ver `sync.md`) y emite `agent-tasks:changed` |
| `agent-tasks:maintain` | handle | `(dirOrPath, liveIds?)` → `{ok, changed, blocks, busy?, error?}` — huérfanos (`orphanedAt` + 7 días, regla del CLI) con las secciones de disco + `liveIds` (ids que el renderer aún tiene sin guardar); también reescribe un fichero con marcas `> ⚠` de una fusión. Nada con una nota cifrada o sin `agent.md` |
| `agent-tasks:reconcile` | handle | `(dirOrPath, id)` → `{ok, changed, busy?, error?}` — el bloque de la tarea toma **el estado que su línea tiene en disco** (lo lee main; no llega por parámetro) y, si pasa a `done`/`failed` sin `finishedAt`, se lo pone. Sin bloque pero con un bloque que esta app descartó (`agent-tasks:dismiss`) y el marcador de nuevo en una línea en disco, **lo devuelve** (con el estado de la línea, sin `orphanedAt`). Lo llama el renderer tras guardar cualquier edición local que cambie un marcador, deshacer/rehacer incluidos (`agentTasksStore.followLines`). Nada sin bloque (ni descartado), sin línea, si ya coinciden o con nota cifrada |
| `agent-tasks:new-id` | handle | `(alsoTaken?)` → `string` — id nuevo (5 `[a-z0-9]`) que no usa ninguna nota legible del dir (marcadores de sus secciones + bloques de sus `agent.md`) ni `alsoTaken`. **Lee y parsea todas las notas**: la app no lo usa para "apuntar" (genera el id en el renderer, `newAgentTaskIdFor` — `.agents/context/agent-tasks/ui.md` § "Tareas con agentes: interfaz") |
| `agent-tasks:get-settings` / `agent-tasks:set-settings` | handle | `settings.json` → `agentTasks` (local): `{enabled, onFinish, staleMinutes, discardAfterDays, launch, agent, agentCommand, agentUrl, batchMode, models, efforts}` — **salvo `enabled`, que es el valor efectivo**: el de `ui-settings.json` (`agentTasks.enabled`, sincronizado) si es booleano, si no el de `settings.json` (`effectiveAgentTasksEnabled`). `set` recibe un patch parcial, sanea (`patchAgentTaskSettings`) y conserva las claves que no conoce (y solo escribe las de lanzamiento que el patch nombra); un `enabled` del patch se escribe en `ui-settings.json` (+ `schedulePush`) **y** en `settings.json` (copia local, el respaldo). Devuelve los ajustes efectivos y, **si cambió algo**, los emite a todas las ventanas (`agent-tasks:settings-changed`). Ese mismo evento sale cuando el interruptor llega por sync (pull de GitHub o Cloud, o `ui-settings.json` cambiado por otro proceso) — `.agents/context/agent-tasks/ui.md` § "Tareas con agentes", interruptor sincronizado |
| *(lock)* | — | Las tres escrituras de arriba (`dismiss`, `maintain`, `reconcile`) y la purga al cifrar corren bajo el **lock por carpeta de nota que comparte con el CLI** (`electron/agentLock.ts`, en el dir de ajustes **del CLI**) y escriben `agent.md` de forma atómica. Son asíncronas: si el lock sigue ocupado a los 2 s responden `busy: true` **sin haber escrito nada** (reintentable) — `.agents/context/cli/core.md` § CLI "Lock entre procesos" |
| `agent-run:info` | handle | `{terminal: boolean, node: boolean}` — `terminal`: ¿puede esta build abrir una terminal con el CLI empaquetado? (`false` en Microsoft Store: ahí *Run* solo existe con una app de escritorio elegida). `node`: ¿hay con qué ejecutar el CLI en esa terminal? — en Windows, un Node.js 18+ en el `PATH` (el binario de la app no recibe la consola; respuesta cacheada 5 min, el lanzamiento vuelve a mirar). **Solo se busca —se ejecuta `node --version`— con la función activada (el `enabled` efectivo, ver `agent-tasks:get-settings`) y `launch: 'terminal'` leídos por main**; con la función apagada, una app de escritorio elegida o en macOS/Linux no se ejecuta nada y vale `true`. El renderer vuelve a preguntar cuando cambian esos dos ajustes. Con `node: false` *Run* en terminal no se ofrece |
| `agent-run:get-folder` | handle | `(noteId)` → `{folder: string \| null, exists}` — la carpeta del proyecto de la nota (`agentTasks.folders`, local) y si sigue existiendo |
| `agent-run:list-folders` | handle | `()` → `{ [noteId]: {folder, exists} }` — **solo lectura**: las carpetas de proyecto de **todas** las notas de una vez (las de `agentTasks.folders` con id válido y ruta no vacía, `agentRun.agentFolders`). La usa la vista de agentes del cerebro (`agentTasksStore.loadAllFolders`): una nota con carpeta es un proyecto — `.agents/context/agent-tasks/agents-view.md` § "Tareas con agentes: la vista de agentes del cerebro" |
| `agent-run:pick-folder` | handle | `(noteId)` → `{folder}` \| `{canceled: true}` — abre el diálogo nativo de carpetas y guarda lo elegido (la **única** vía por la que se fija una carpeta, junto al preflight) |
| `agent-run:preflight` | handle | `(noteId)` → `{ok: true, folder}` \| `{ok: false, code, agent?, detail?}` — **antes de encolar o mover ninguna tarea**: función activada y nota no cifrada (`disabled`), en Windows + terminal un Node.js 18+ en el `PATH` (`node_not_found`, antes de cualquier diálogo), carpeta (la pide con el diálogo nativo si falta; `unc_folder` en Windows + terminal), **aprobación nativa** del comando/enlace personalizado (`dialog.showMessageBox` con el texto literal; se guarda como hash en `agentTasks.approved`) y, en modo terminal, agente instalado (dry-run del CLI sin tareas). `code: 'canceled'` = el usuario cerró un diálogo; `agent_missing` / `url_missing` = el comando / enlace personalizado está vacío |
| `agent-run:clear-folder` | handle | `(noteId)` — olvida la carpeta de la nota |
| `agent-run:check-url` | handle | `(template)` → `boolean` — ¿se puede abrir esta plantilla de enlace personalizado? (la misma comprobación que hace `open-app`; para el aviso de Ajustes) |
| `agent-run:terminal` | handle | `({noteId, ids, context?, prompt?})` → `{ok: true}` \| `{ok: false, code, agent?, detail?}` — valida con `noteflow run … --dry-run --json` y abre una **terminal externa** en la carpeta de la nota con el CLI empaquetado (`run <ids> [--context-file] --on-finish …`, o `run --prompt-file` sin tareas). El renderer **no** manda comandos ni rutas: ids validados (`[a-z0-9]{5}`), el agente y la carpeta salen de `settings.json`. Pasa la misma puerta que el preflight (sin pedir carpeta; un personalizado sin aprobar vuelve a preguntar). `code`: los del CLI (`agent_not_found`, `agent_invalid`, `no_queued_tasks`, `task_not_found`, `file_unreadable`…) o `no_folder`, `unc_folder`, `disabled`, `canceled`, `agent_missing` (comando personalizado vacío), `no_terminal`, `unsafe_path`, `not_available`, `cli_missing`, `node_not_found` (Windows sin Node.js 18+ en el `PATH`: ahí el CLI corre en la terminal con `node.exe`, no con el binario de la app), `invalid_request`, `failed` — `.agents/context/agent-tasks/run.md` § "Tareas con agentes: ejecutar" |
| `agent-remote:get` | handle | `()` → `{enabled, hostId, name, permissions, agent, pairs: [{id, label, createdAt}], runner: {agent, fromApp, supported, issue}, runWith, hosts: {[hostId]: name}}` (`runner` = con qué se ejecutan las peticiones, `agentRemoteRunner`; `runWith` = el agente al que equivale `agent: 'same'`) — este equipo como **anfitrión** de "Run en otro equipo" (`settings.json` → `agentTasks.remote`) **sin ningún secreto** ni la lista `consumed`; `hosts` = los nombres de los equipos que conoce (el suyo y los de `remoteHosts`), para el informe. No escribe nada (`hostId` es `''` hasta que se activa o se empareja). `.agents/context/agent-tasks/remote.md` § "Tareas con agentes: ejecutar desde otro dispositivo" |
| `agent-remote:set` | handle | `({enabled?, name?, permissions?, agent?})` → lo mismo que `get` — solo esas cuatro claves, saneadas (`patchAgentRemote`; nombre de una línea ≤ 40, `edits` \| `all`, `agent` ∈ `same`\|`claude`\|`codex`\|`gemini`\|`opencode` —otro valor no cambia nada; elegirlo no pide confirmación—); crea el `hostId` la primera vez. **Activar el anfitrión y elegir `all` piden antes confirmación en una ventana de main** (`setAgentRemoteHost` → `confirmInAppWindow`, fuera de la página; *Cancelar* con el foco, `Esc` cancela; activar con `all` —el valor de un anfitrión nuevo— es una sola pregunta que avisa de las dos cosas, `enableAll`): si se cancela no cambia nada. Emite `agent-remote:changed` |
| `agent-remote:pair` | handle | `(label)` → `{code}` \| `{canceled: true}` — tras confirmarlo en la **ventana de confirmación de main** (antes de generar ningún secreto; `pairAgentRemoteDevice`), un par nuevo (8 hex de id + 32 bytes de secreto, de `crypto` de main) y su código `nfrun1.<hostId>.<pairId>.<secreto>.<base64url(nombre)>`, que **solo se devuelve aquí, una vez**. Emite `agent-remote:changed` |
| `agent-remote:unpair` | handle | `(pairId)` — quita ese par: sus peticiones dejan de ejecutarse (`unknown_device`) |
| `agent-remote:hosts` | handle | `()` → `[{hostId, name, pairedAt}]` — este equipo como **solicitante**: `settings.json` → `remoteHosts` (la misma clave que escribe `noteflow devices pair`) sin `pairId` ni secreto |
| `agent-remote:add-host` | handle | `(code)` → `{ok: true, host}` \| `{ok: false, code: 'invalid_code' \| 'own_computer'}` — empareja con un anfitrión desde su código (lo valida main con `parseAgentPairingCode`, el mismo parser que el CLI); el mismo `hostId` sustituye su entrada. **Nunca el código de este mismo equipo** (`own_computer`) |
| `agent-remote:remove-host` | handle | `(hostId)` — lo olvida de `remoteHosts` |
| `agent-remote:request` | handle | `({noteId, ids, hostId})` → `{ok: true, host}` \| `{ok: false, code}` — pide a ese anfitrión que ejecute esas tareas: **main firma** (el renderer nunca ve secreto ni firma) sobre las líneas **en disco** (el renderer ya las dejó `queued` y esperó a que se guardaran) y escribe `runOn/runVia/runAt/runSig` en el bloque de cada tarea de `agent.md` (crea el bloque si falta; nunca toca una sección), bajo el lock. `code`: `invalid_request`, `disabled` (función apagada, nota cifrada o vinculada), `not_paired`, `own_computer` (el `hostId` de este equipo), `task_not_found` (también si la carpeta encontrada por nombre no tiene ese `id` en su frontmatter), `not_queued`, `busy` (lock), `failed` |
| `agent-run:open-app` | handle | `({noteId, prompt})` → `{ok: true, app, promptCopied}` \| `{ok: false, code}` — abre la app de escritorio de los ajustes (`claude://`, `codex://`, `opencode://` (OpenCode ≥ 2.4) o la plantilla personalizada **validada y aprobada por el usuario en el diálogo nativo**) en la carpeta de la nota con el prompt. Main construye la URL; canal propio (`app:open-url` sigue siendo solo https). `promptCopied`: el prompt no cabía en un enlace → está en el portapapeles y el enlace lleva solo la carpeta. `code`: `no_folder`, `disabled`, `canceled`, `url_missing` (enlace personalizado vacío), `agent_missing`, `invalid_url`, `open_failed`, `invalid_request` |
| `whats-new:get-seen` | handle | Tour "What's new": `{seen: string[], disabled: boolean}` — ids de diapositiva ya mostradas en este dispositivo (`settings.whatsNewSeen`, saneado) y `disabled` = env `NOTEFLOW_DISABLE_WHATS_NEW=1` (sin popup de arranque) |
| `whats-new:mark-seen` | handle | `(ids)` → unión saneada con `settings.whatsNewSeen` (nunca borra; solo escribe si cambia) → devuelve la lista resultante |
| `groups:get` / `groups:set` | handle | Grupos → `groups.json` (en dir de notas, se sincroniza; escrito con `writeRootMetadata`: atómico, bajo el lock del fichero y reconocido por contenido por el watcher) |
| `folders:get` / `folders:set` | handle | Carpetas → `folders.json` (en dir de notas, se sincroniza; igual que `groups:set`) |
| `section-colors:get` / `section-colors:set` | handle | Color por sección → `section-colors.json` (saneado, se sincroniza) |
| `note-order:get` / `note-order:set` | handle | Orden manual de notas → `note-order.json` (en dir de notas, se sincroniza). Los ids de notas vinculadas (`lnk:`) nunca van al fichero: `set` los separa al orden local de `linked-notes.json` y `get` los recombina (ver `.agents/context/notes/linked.md` § "Notas vinculadas") |
| `templates:get` / `templates:set` | handle | Plantillas de nota → `templates.json` (en dir de notas, se sincroniza) |
| `snippets:get` / `snippets:set` | handle | Fragmentos del toolbar → `snippets.json` (dir de notas, se sincroniza). Main sanea en las dos direcciones (`electron/snippetsFile.ts`); `set` hace broadcast **`snippets-updated`** (no `notes-updated`, que recargaría todas las notas) a las demás ventanas + `schedulePush` |
| `notes:export` | handle | Exporta a `.noteflow`/`.json`/`.md`/`.txt` (diálogo de guardado) |
| `notes:parse-import-file` | handle | Abre y parsea un archivo de importación (incluye `.md`/`.txt`) |
| `notes:parse-external-import` | handle | Importa de otras apps (`'md-folder'\|'notion'\|'keep'\|'onenote'`; `opts.folder` = OneNote desde carpeta): solo IO en main, devuelve `ExternalNote[]` normalizado; la conversión html→md y grupos son del renderer (detalle en `patterns.md` → Importación) |
| `notes:write-imported` | handle | Escribe las notas importadas (filenames saneados) |
| `alarms:schedule` | on | Registra el set de alarmas en el motor del main; dispara las vencidas |
| `edit:command` | on | `('cut' \| 'copy' \| 'paste')` → comando de edición de Chromium en la ventana emisora (menú de texto) |
| `edit:copy-image-at` | on | `(x, y)` sin zoom → `copyImageAt` en la ventana emisora |
| `window:minimize` / `maximize` / `close` | on | Controles de ventana (frameless). Actúan sobre la ventana EMISORA; `close` oculta la principal (tray) y destruye cualquier otra (sticky, ventana de sección) |
| `window:get-id` | on (sync) | webContents id de la ventana (para filtrar broadcasts) |
| `app:get-hardware` | on (sync) | Núcleos, modelo/velocidad de CPU y RAM (`os`); el preload lo lee una vez al cargar → `window.noteflow.hardware` (ver `ai.md`) |
| `gpu:get-status` | handle | Aceleración por GPU según main (`GpuStatus`: `accel` unknown/hardware/software, `lost`, `crashed` — `electron/gpuStatus.ts`) → `window.noteflow.getGpuStatus()`; el cerebro muestra 2D mientras es por software |
| `app:relaunch` | handle | «Restart NoteFlow»: `relaunchAfterQuit(restartArgv(process.argv))` + `app.quit()` (sale de verdad: `before-quit` pone `isQuitting`) — lo usa el aviso del cerebro sin aceleración |
| `app:get-user-name` | on (sync) | Nombre de la carpeta home (`path.basename(os.homedir())`); el preload lo lee una vez → `window.noteflow.systemUserName` (línea de identidad del pie del sidebar) |
| `window:open-sticky` | on | Abre ventana sticky flotante |
| `window:open-section-window` | on | `(noteId, sectionId, nearCursor?)` → abre una ventana solo-editor (`#section-window?…`, `SectionWindowApp`); si una ventana de sección ya muestra esa nota+sección, la enfoca. `nearCursor` (nota arrastrada fuera de la ventana) la coloca en el puntero en vez de en cascada |
| `window:section-window-target` | on | La ventana de sección informa de la nota+sección que muestra (para el "enfocar si ya existe" del canal anterior y la recarga tras crash) |
| `window:set-size` | on | Redimensiona la ventana (usado por sticky) |
| `window:set-always-on-top` | on | Alterna `alwaysOnTop` de la ventana emisora (sticky; chincheta de la ventana de chat) |
| `window:fold-to-corner` / `window:unfold` | on | Anima el plegado/desplegado de stickies. `fold` recibe el tamaño de la píldora `{width, height, slot}` (px CSS en el renderer; el preload lo pasa a DIP) |
| `window:sticky-pill-size` | on | `(size, ready)`: la píldora midió su título (cambio de título/fuente, o arranque ya plegada: no se muestra hasta un `ready`). Main responde con `sticky-pill-layout` `{side, settled}` (evento main → esa ventana) |
| `window:sticky-pill-expand` | on | La píldora quiere enseñar (o no) sus botones; en Windows main anima la región y, mientras esté expandida, manda `sticky-pill-left` (evento main → esa ventana, repetido) si el cursor está fuera de ella |
| `window:sticky-drag` | on | `(dragging, point?)`: empieza/acaba un arrastre propio de una sticky; entre medias main la mueve con el cursor, o con `point` (dedo/lápiz, reenviado en cada movimiento) |
| `window:sticky-background` | on | Color (`#rrggbb`, validado) de la ventana de una sticky bajo la página; solo Windows |
| `window:sticky-opacity` | on | Opacidad objetivo de la sticky, fundida (sin efecto en Linux: CSS) |
| `sync:get-status` | handle | Estado del sync **GitHub** (`enabled`, `connected`, owner, repo, lastSync, error, `initialPullStatus`, `conflictCopies?`, `conflictMerges?`, `originChoice?: {previous: {owner, repo}, next: {owner, repo}, stale?, staleFrom?: {email?}}` — presente mientras el dir de notas viene de otro repo y no se ha elegido, ver `sync.md` "Origen del dir de notas") |
| `sync:get-active-status` | handle | Estado NORMALIZADO del proveedor **activo** para el botón de la titlebar y su tarjeta de estado: `{backend: 'github'\|'cloud'\|'none', active, lastSync, error, initialPullStatus, pendingUploads, autoSyncIntervalMs?, history?: [{at, files, ok}], filesToday?, conflictCopies?: {count, titles, at}, conflictMerges?: {count, titles, at}, originChoice?: {previous, next, key, stale?, disconnectsGithub?}, github?: {owner, repo}, cloud?: {keysState, keysMode, realtimeConnected}}` (`originChoice` = elección de origen pendiente del backend activo: `previous`/`next` son etiquetas legibles — GitHub `owner/repo`, Cloud el email de la cuenta; `''` = desconocida → el renderer pone un texto genérico —, `key` = clave opaca que vuelve con la respuesta a `sync:resolve-origin`, `stale` = las notas vienen del OTRO backend (`previous` lo nombra), `disconnectsGithub` (solo Cloud) = "usar solo lo remoto" desconecta GitHub Sync; espeja `getActiveSyncProvider()` — ver `syncProvider.ts`/`sync.md`; `conflictCopies` = aviso de copias de conflicto del backend activo, sea Cloud o GitHub; `conflictMerges` = notas fusionadas con marcas de conflicto ⚠️, mismo formato) |
| `sync:dismiss-conflict-copies` | handle | Descarta el aviso de **copias de conflicto**, de **copias sin cifrar** (`unencryptedCopies`) y de **fusiones con marcas** (`conflictMerges`) de la tarjeta del botón de sync (limpia el de **ambos** backends — `cloudSync`/`githubSync.dismissConflictCopies()` — y emite `cloud:status-changed` + `sync:status-changed`); las copias siguen siendo notas |
| `sync:initiate` | handle | Inicia Device Flow OAuth (recibe `repo`); al completar → `sync-auth-complete` (`{ok, owner?, repo?, error?, pendingOriginChoice?}`) + autosync. Con `pendingOriginChoice: true` no hubo pull ni push ni migración: falta la elección de origen |
| `sync:resolve-origin` | handle | `(choice: 'merge' \| 'replace' \| 'cancel', backend?: 'github' \| 'cloud', key?: string)` → `{ok, error?, detail?}` (`backend` por defecto `'github'`; una sola guarda de reentrada para los dos; `key` = `ActiveSyncStatus.originChoice.key` de la elección en pantalla — si la pendiente ya es otra → `not-pending`). Resuelve la elección de origen pendiente de ese backend; si no tiene ninguna → `not-pending` (también con `cancel`). GitHub: `merge` = connect de siempre (pull + subir todo), `replace` = archiva lo local en `userData/notes-archive/` y luego pull (si el archivo falla → `error: 'archive-failed'`, sin pull, sigue pendiente), `cancel` = lo mismo que `sync:disconnect`. Cloud: `merge` = adopta la cuenta y lanza un ciclo (primer sync: baja la cuenta y sube lo local), `replace` = archiva, adopta, desconecta GitHub si estaba conectado y ciclo (solo baja), `cancel` = Cloud off (como "Turn off": `stopCloudAutoSync` + `dropRestoreSurface('cloud')`; sesión, notas y origen intactos). Otros `error`: `invalid`, `busy`, `settings-unreadable`, `settings-unwritable`, `not-connected` (GitHub), `not-enabled`/`not-signed-in` (Cloud) — ver `sync.md` "Origen del dir de notas". Preload: `resolveGithubOrigin(choice, key?)` / `resolveCloudOrigin(choice, key?)` |
| `sync:archives-status` / `sync:open-archives` | handle | `{hasArchives}` = existe alguna copia en `userData/notes-archive/` (carpetas con `manifest.json`) / abre esa carpeta con `shell.openPath` (`{ok}`) — Ajustes → Sync, "Open local copies" (`SyncOriginNotices.tsx`: fila "Local copies" de la vista general, o al pie del selector y de los detalles) |
| `sync:cancel-auth` | handle | Cancela un Device Flow en curso |
| `sync:disconnect` | handle | Desconecta GitHub, para autosync, limpia settings y emite `sync:status-changed` (`disconnectGitHub` solo lo emite si cambia `initialPullStatus`). Después borra la copia del token del CLI (`cliGithubToken`) si quedó huérfana (`cliConnect.cleanupAfterAppGithubDisconnect`; en Windows el `githubSync` borrado era también el del CLI) |
| `cli-connect:get-status` | handle | Ajustes → Sync → "Connect the CLI too": qué tiene el CLI, leído de **su** `settings.json` → `{available, cloud: {connected, email?}, github: {connected, owner?, repo?, canDisconnect}}` (`available` = se encontró el CLI empaquetado; siempre `false` en la versión Store, donde la UI ni muestra la sección). Cloud = presencia de `cliAccount` (nunca se lee su refresh token). Detalle en `.agents/context/cli/core.md` § CLI "Conectar también el CLI" |
| `cli-connect:cloud-send-code` / `cli-connect:cloud-verify` | handle | Cloud, pasos 1 y 2: ejecuta el CLI empaquetado (`process.execPath` + `ELECTRON_RUN_AS_NODE=1`) con `cloud login <email> --send-code` y `cloud login <email> --code <código> --no-pull`. El email es el de la cuenta de la app (lo pone main); el código se valida en main (`^\d{6,10}$` tras quitar espacios/guiones) antes de llegar al argv → `{ok:true, status} \| {ok:false, error, detail?}` (`error`: `invalidCode`/`rateLimited`/`network`/`notSignedIn`/`cliMissing`/`failed`/`originChoicePending` — este último sin ejecutar el CLI mientras la elección de origen de Cloud está pendiente; `detail` = línea `Error:` del CLI) |
| `cli-connect:cloud-disconnect` | handle | `cloud logout` del CLI (revoca solo su sesión, `scope=local`) |
| `cli-connect:github-connect` / `cli-connect:github-disconnect` | handle | GitHub: copia owner/repo/token de la app al CLI (`githubSync.getConnectionForCli()`, tras confirmar en la UI) o lo quita. **Nunca** escribe el `githubSync` del fichero en Windows (es el de la app): ahí usa la clave propia del CLI `cliGithubToken`. `error: 'notConnected' \| 'noRepo' \| 'mismatch' \| 'failed' \| 'originChoicePending'` (este último: la elección de origen de GitHub está pendiente o su puerta está cerrada) |
| `sync:pull` | handle | Sync manual de **GitHub** (Settings → Sync → GitHub "Sync now"): drena el journal y luego pull. Rechazado con Cloud activo (`error: 'cloud-enabled'`, ver `sync.md`); con una elección de origen pendiente no sincroniza nada (`error: 'origin-choice-pending'`) |
| `sync:pull-active` | handle | Sync manual enrutado al backend **activo** (Cloud si `enabled`, GitHub si no): pull **y** drain del journal (ver `sync.md`) — lo usa el botón de la titlebar. Cloud con la elección de origen pendiente → no sincroniza (`error: 'origin-choice-pending'`) |
| `sync:mirror-to-github` | handle | **Espejo local → repo**: deja GitHub como copia exacta del disco (sube lo que difiere, borra lo que ya no existe). **Solo con Cloud habilitado** (gate en `main.ts`; si no → `{ok:false, error:'cloud-required'}`). Con la puerta de origen **de Cloud** cerrada (las notas en disco son de otra cuenta, o settings ilegible) → `'origin-choice-pending'` (el mismo código que el motor de GitHub usa como defensa en profundidad). No cambia nada local — ver `sync.md` |
| `account:get-status` | handle | Estado público de la cuenta NoteFlow (`{configured, signedIn, email, entitlements: {ai, cloud}, entitlementsKnown, entitlementsFetchedAt, sessionLocked, aiCheckoutConfigured, cloudCheckoutConfigured, bundleCheckoutConfigured, hasBillingSubscription, bundleUpgradeAvailable}`; `entitlementsKnown: false` = desconocidas, no "sin plan" (ver `.agents/context/monetization/account.md` § 2); `hasBillingSubscription` = tiene/tuvo una suscripción de Lemon Squeezy, gate de "Manage subscription"; `bundleUpgradeAvailable` = una sola de AI/Cloud vía una sola suscripción de LS activa → el Bundle se ofrece como cambio de plan) — **nunca** tokens |
| `account:request-otp` | handle | Envía el código OTP (8 dígitos) por email (Supabase GoTrue, `create_user: true`) |
| `account:verify-otp` | handle | Verifica `(email, code)` → guarda sesión (refresh token cifrado en `settings.account`) + primer fetch de entitlements |
| `account:sign-out` | handle | Logout best-effort en el servidor (`/auth/v1/logout?scope=local`: solo esta sesión) + limpia la sección `account` y el estado. La app vuelve a su estado gratuito: Cloud `enabled=false`, **sesión de claves borrada** (DEK + cache + `keysMode`/`remoteKeysKnown`), IA gestionada → proveedor BYO/local, y se guarda `accountRestore` (ver `.agents/context/cloud/overview.md` § 4 "Cerrar sesión") |
| `account:delete` | handle | "Delete account": `account.deleteAccount` llama (con el access token, refrescado si hace falta) a la Edge Function `delete-account` (cancela la suscripción de LS y borra usuario + datos de Cloud). Éxito → limpia la sesión como un sign-out (sin `/logout`; el flanco de sign-out hace el teardown habitual) y además el handler apaga Cloud (red de seguridad, **sin tocar las notas locales**) y borra `accountRestore`. Devuelve `{ok, accountGone?, staleSession?}` o `errorCode` `sessionExpired` (401 tras reintentar), `deleteBillingFailed` (502: no se borró nada), `deleteFailed`, `network`…; un fallo deja la sesión como estaba. Ver `monetization.md` "Borrado de cuenta" |
| `account:refresh-entitlements` | handle | Relee `subscriptions` vía PostgREST/RLS y re-deriva `{ai, cloud}` (y las cachea en `account.entitlementsCache`). **Single-flight** (comparte la petición en curso de la misma sesión); un fallo transitorio entra en el **backoff** de reintentos automáticos (también al volver de suspensión / recuperar la red). `errorCode`: `network` (sin conexión — también si falla el refresh del token por red), `sessionLocked` (llavero del sistema bloqueado), `refreshFailed` (error del servidor), `notSignedIn`, `notConfigured`. Ver `.agents/context/monetization/account.md` § 2 |
| `account:open-checkout` | handle | Abre el checkout de Lemon Squeezy en el navegador con `checkout[custom][user_id]` (URL construida en main — el userId no cruza al renderer) |
| `account:upgrade-to-bundle` | handle | "Upgrade" del Bundle con AI o Cloud ya pagado: `account.upgradeToBundle` llama (con el access token) a la Edge Function `billing-change-plan`, que **cambia el plan** de esa misma suscripción de Lemon Squeezy (prorrateado, cobro inmediato, mismo intervalo) — nunca un segundo checkout; tras el OK re-pide entitlements hasta ver el Bundle. Sin fallback. Ver `.agents/context/monetization/account.md` § 2 "Pasar al Bundle" |
| `account:open-billing-portal` | handle | "Manage subscription": pide a la Edge Function `billing-portal` (con el access token) el enlace pre-firmado del customer portal de Lemon Squeezy y lo abre con `shell.openExternal`; ante **cualquier** fallo abre el portal genérico de la store (`LEMONSQUEEZY_STORE_PORTAL_URL`, login por email). Ambas URLs pasan la allowlist https + `*.lemonsqueezy.com` (`electron/billingPortal.ts`). Devuelve `{ok, via: 'customerPortal'\|'storePortal'}` o `errorCode: 'billingPortalUnavailable'`. Ver `.agents/context/monetization/account.md` § 2 |
| `cloud:get-status` | handle | Estado público de NoteFlow Cloud (`{configured, enabled, signedIn, keysState: 'unlocked'\|'locked'\|'no-keys', keysMode: 'managed'\|'e2ee'\|null, lastSync, error, initialPullStatus, realtimeConnected, conflictCopies?, conflictMerges?, originChoice?}`; `originChoice` = `{previous:{userId,email?}, next:{userId,email?}, stale?, staleFrom?:{owner,repo}, githubConnected?}` solo mientras la elección de origen está pendiente) — **nunca** material de claves |
| `cloud:setup` | handle | Passphrase → genera DEK + recovery code, sube `user_keys` y desbloquea; **devuelve el recovery code UNA vez** (no se persiste) — setup en modo e2ee (privado) |
| `cloud:setup-managed` | handle | Setup en modo managed (estándar, el default): genera la DEK y la deposita en la Edge Function `cloud-keys`, que la envuelve con la KEK del operador — sin passphrase ni recovery |
| `cloud:unlock` | handle | Desbloquea la sesión de claves e2ee con passphrase o recovery code (DEK solo en memoria del main + cache safeStorage) |
| `cloud:auto-unlock` | handle | Dispara el unlock silencioso managed (`autoUnlockManaged`, single-flight, nunca lanza) — lo pollea el panel mientras esté `locked`+managed |
| `cloud:upgrade-e2ee` | handle | Upgrade managed → e2ee: re-envuelve la DEK vigente con passphrase + recovery nuevos y anula `dek_managed_ct`; **devuelve el recovery code UNA vez** |
| `cloud:downgrade-managed` | handle | Downgrade e2ee → managed: envía la DEK vigente (requiere `unlocked`) a `cloud-keys/downgrade`, que la envuelve con la KEK del operador y anula las columnas passphrase/recovery (dejan de funcionar). Confirmado y avisado en la UI (ver `.agents/context/cloud/overview.md` § 4) |
| `cloud:lock` | handle | Descarta la DEK en memoria y su cache cifrada |
| `cloud:enable` / `cloud:disable` | handle | Activa/desactiva el motor Cloud (activarlo toma prioridad sobre GitHub Sync — mutuamente excluyentes — y lanza pull inicial + polling); desactivar conserva journal y marcas |
| `cloud:pull` | handle | Sync manual de la nube ("Sync now"): ciclo completo — pull incremental + drain del journal — por el runner single-flight del auto-sync (mismo contrato de broadcast que `sync:pull`). Con la elección de origen pendiente no sincroniza nada (`error: 'origin-choice-pending'`) |
| `cloud:versions-list` | handle | `(target: {notePath, sectionId})` → `{ok:true, versions: CloudVersionMeta[]}` (máx. 200, `seq` desc; lista vacía = sin versiones) \| `{ok:false, errorCode}` — historial de una sección (`electron/cloudVersions.ts`, ver `.agents/context/cloud/overview.md` § 4). No exige `cloudSync.enabled`; nunca lanza |
| `cloud:versions-get` | handle | `(target, id)` → `{ok:true, version: {id, seq, editedAt, reason, content}}` \| `{ok:false, errorCode}` (`not-found` = podada o fuera de los 30 días; `decrypt-failed` también si el `path_key` de la fila no es el del fichero) |
| `cloud:versions-snapshot` | handle | `(target)` → `{ok:true}` \| `{ok:false, errorCode}` — guarda el texto actual de la sección en el historial antes de restaurar: sube lo pendiente de ese fichero (`cloudSync.flushPathForSnapshot`, ver `sync.md`) y llama a la RPC `cloud_snapshot_file`. Códigos propios: `sync-off`, `sync-pending`, `no-subscription` |
| `ai:get-settings` / `ai:set-settings` | handle | Lee/escribe `settings.ai` (enabled, modelId); `set` aplica al worker y emite estado |
| `ai:related` | handle | Notas relacionadas con la **sección activa** (centroides + coseno) |
| `ai:search` | handle | Búsqueda semántica híbrida (vector + FTS5, RRF). La usa el RAG del chat (Fase 3) |
| `ai:graph` | handle | Aristas de contenido nota-a-nota (centroides por nota + coseno) para la vista cerebro (Fase 2) |
| `ai:reindex-all` | handle | Reindexa TODAS las secciones en background (lotes de 16) con progreso |
| `ai:get-stale` | handle | `{stale, count}`: si el índice va por detrás de las notas (main lleva la cuenta, persistida). Se emite además por el evento `ai:index-stale` — detalle en `ai.md` |
| `ai:llm-get-config` / `ai:llm-set-config` | handle | Lee/escribe `settings.aiLlm` (config del LLM por proveedor). `get` saneado (sin key); `set` aplica al **preset activo** (clave/modelo/baseUrl por proveedor) y cifra la key con `safeStorage`. Ambos aceptan un **`preset` opcional** (id conocido, `llm.isKnownPreset`): `get` devuelve la vista propia de ese preset (`llm.toPublicFor`, sin `lastByoProvider` si no es el activo) y `set` edita **solo** `byPreset[preset]` sin cambiar `active` (ignora `active` en el patch; no toca `lastByoProvider` ni la restauración pendiente) — Ajustes → IA edita una fuente antes de activarla. Un id desconocido se rechaza. El `baseUrl` se **ignora** (no se persiste) en presets con `editableBaseUrl: false` — sobre todo `noteflow`, cuya credencial es el token de Supabase; `effectiveBaseUrl` aplica la misma regla al leer. Sin `preset`, `disabled: true/false` apaga/enciende el asistente (`aiLlm.disabled`, sin tocar el resto) y cualquier `active` lo enciende; al cambiar, emite `ai:llm-presets-changed` y, al apagar, cierra la ventana de chat despegada (ver `.agents/context/ai/llm-chat.md` § «Asistente desactivado») |
| `ai:llm-link-subscription` / `ai:chatgpt-accounts` | handle | Conecta o desvincula en este equipo la suscripción de ChatGPT, Claude o Copilot. La lista de cuentas de ChatGPT contiene identidad pública y estado. Los tokens quedan en main, cifrados fuera de las notas, o en Claude Code. Al cambiar una conexión se invalidan los turnos y confirmaciones pendientes de ese proveedor y se notifica a todas las ventanas. Detalle en `ai.md` |
| `ai:llm-presets` | handle | Catálogo de presets de proveedor (`electron/ai/llm/presets.ts`, vía `llm.listPresets()`): el preset `noteflow` lleva el **catálogo efectivo** de modelos (el descargado del proxy y cacheado en `settings.aiManagedCatalog`, o las constantes de respaldo) — ver `ai.md` |
| `ai:llm-list-models` / `ai:llm-test` | handle | Lista modelos del proveedor activo / valida conexión+credenciales. Con `preset` opcional (id conocido) trabajan sobre ese preset como si fuera el activo, en una copia en memoria (`llm.asActivePreset`, nunca se persiste). Con `noteflow` (activo o pasado como `preset`), `list-models` **re-descarga el catálogo** del proxy (forzado) y devuelve el efectivo; si falla, la caché sigue vigente y solo se informa del error |
| `ai:chat` | handle | Chat **agéntico** con streaming: contexto RAG + bucle de tool-calling, emite por eventos, admite `attachmentIds[]` (detalle en `ai.md` → Chat agéntico). `context?: {allNotes, items[], openNote?}` (solo sidebar del editor / ventana de chat): notas/secciones explícitas y RAG solo con `allNotes`; sin `context` = cerebro (ver `ai.md` → Chat en el editor). Con el asistente en Off (`aiLlm.disabled`) no arranca: emite `ai:chat-error` con `chatErrors.assistantOff` |
| `ai:chat-undo` | handle | `(toolCallId, force?)` → deshace una edición de nota del agente desde el snapshot en memoria de main → `{ok:true} \| {ok:false, reason:'modified'\|'unavailable'\|'conflict'\|'encryption'\|'error'}` (`modified` = la nota cambió tras la edición; la UI confirma y reintenta con `force`. `conflict` = habría que re-crear la nota o una sección borrada después; `encryption` = se cifró/descifró después; ninguno se puede forzar) |
| `ai:flush-edits-done` | on | `(token)` — la ventana principal confirma que escribió sus guardados pendientes (respuesta al evento `ai:flush-edits`) |
| `ai:chat-window-open` | handle | (solo ventana principal) `(handoff)` → crea/enfoca la **ventana de chat despegada** y le guarda la conversación; `{ok:false}` con el asistente apagado |
| `ai:chat-window-is-open` | handle | `boolean` — si la ventana de chat existe (la principal lo consulta tras recargar) |
| `ai:chat-window-get-state` | handle | (solo ventana de chat) `{handoff, editorTarget}` — la conversación entregada + la nota/sección abierta en la principal |
| `ai:chat-window-focus` / `ai:chat-window-recall` | on | Enfoca la ventana de chat / le pide que devuelva la conversación y se cierre ("Traer aquí") |
| `ai:chat-window-return` | on | (solo ventana de chat) `(handoff \| null)` → main lo reenvía a la principal y destruye la ventana |
| `ai:chat-window-editor-target` | on | (solo ventana principal) nota/sección del panel activo `{noteId, noteTitle, sectionId?, sectionName?, encrypted, sectionAiHidden} \| null`; main lo cachea y lo reenvía a la ventana de chat |
| `ai:chat-window-ask` | on | (solo ventana principal) `(prompt)` → "Ask AI" de la paleta con el chat despegado: main enfoca la ventana de chat y le reenvía el prompt (chat nuevo) |
| `ai:chat-window-command` | on | (solo ventana de chat) `{type:'open-note', noteId, sectionId?} \| {type:'open-ai-settings'}` → main enfoca la principal y se lo reenvía |
| `ai:chat-pick-files` / `ai:chat-remove-file` | handle | Adjuntos del chat a la caché `chatFiles` del main (persisten para preguntas de seguimiento); devuelve solo metadatos — los bytes NUNCA cruzan al renderer |
| `ai:chat-cancel` | on | Aborta un `ai:chat` en vuelo por `requestId` (AbortController); también resuelve confirmaciones pendientes |
| `ai:chat-confirm` | on | Resuelve la confirmación de una tool destructiva por `toolCallId` (`{toolCallId, approved}`) |
| `ai:chats-load` / `ai:chats-save` | handle | Historial de chats en `userData/ai-chats.json` (local, NO se sincroniza) |
| `ai:llm-usage` | handle | Consumo mensual del plan NoteFlow AI (`GET <ai-proxy>/usage`): `{used, limit, autocomplete?: {used, limit}}` o `null` ante cualquier fallo. `autocomplete` (la parte que puede gastar el autocompletado) falta si el proxy no lo informa |
| `ai:autocomplete-get` / `ai:autocomplete-set` | handle | Autocompletado con IA del editor: `{enabled, available}` — `enabled` = `settings.aiAutocomplete.enabled` (local, off por defecto), `available` = plan NoteFlow AI usable (`isManagedAiUsable`). `set(enabled)` persiste, aborta lo que haya en vuelo al apagar y emite el evento `ai:autocomplete-changed` a todas las ventanas (también se emite en cada cambio de estado de la cuenta) |
| `ai:complete` | handle | `({requestId, before, after, title?, section?, sections?})` (los tres últimos: título de la nota, sección activa y nombres de las demás secciones — nunca el de una `aiHidden`) → una sugerencia para el texto alrededor del cursor vía `POST <ai-proxy>/autocomplete` (el servidor fija prompt y modelo). Emite `ai:complete-partial` (`{requestId, text}`, texto limpio acumulado) al remitente según llega el stream y resuelve `{ok: true, text}` o `{ok: false, reason, retryAt?}` (fallos silenciosos; `retryAt` = no volver a pedir hasta entonces). Comprueba el ajuste y el plan antes de enviar — ver `.agents/context/ai/autocomplete.md` § "Autocompletado con IA" |
| `ai:complete-cancel` | on | Aborta un `ai:complete` en vuelo por `requestId` |
| `activity:record-edit` | on | `(noteId)` → apunta que el usuario editó esa nota hoy en el log de actividad por dispositivo (`userData/activity-log.json`). Lo envía `applyNoteUpdate` de `notesStore` (todas las ediciones de usuario: editor, sticky, ventana de sección, overviews, menús); main lo llama también para las ediciones de nota del agente del chat (`ToolContext.onNoteEdited`). Nunca desde sync pull, imports, migración ni autoborrado de notas temporales. Escritura con debounce (2 s) + atómica (tmp + rename), flush en `will-quit` |
| `activity:get-log` | handle | `{days: Record<'YYYY-MM-DD', noteId[]>}` (podado) — lo lee la sección Activity de Ajustes → General (`ActivitySummary.tsx`: días tocados por nota en las últimas 4 semanas, lógica en `lib/activitySummary.ts`) |
| `ai:profile-pick-files` / `ai:profile-remove-file` | handle | Segundo cerebro: file picker capado por capacidades del proveedor a una caché en main (solo metadatos al renderer) |
| `ai:profile-generate` | handle | Segundo cerebro: `{fields[], fileIds[], urls[], locale?}` → prompt + adjuntos nativos → LLM → `{title, sections[]}` (detalle en `ai.md` → Segundo cerebro). Con el asistente en Off devuelve `{ok:false, error}` (`chatErrors.assistantOff`) |
| `ai:profile-get-status` / `ai:profile-set-completed` | handle | `settings.aiProfile` = `{completedAt, noteId?}` (cuestionario mostrado una vez + id de la nota de perfil generada, para enlazar/regenerar sin duplicar). `set-completed(noteId?)`: sin `noteId` = "Not now" (saltado) |

**Eventos main → renderer** (suscripción vía `window.noteflow.on*`):
`new-note`, `notes-updated` (filePath?, senderId? — `filePath` es la carpeta de una nota, o la ruta del
`.md` de una **nota vinculada**: `syncNote` desvía las rutas `.md` a `syncLinkedNote`),
`notes-archived` (`{noteIds: string[], dirs: string[]}` — "usar solo las notas de…" movió esas notas al
archivo local `userData/notes-archive/`; va a todas las ventanas justo **antes** del `notes-updated` sin
ruta del archivo. `onNotesArchived` → `notesStore.removeArchivedNotes` (vía `bindArchivedNotes()` en
`App.tsx` — `MainApp`, que respalda la ventana principal y las sticky —, `SectionWindowApp.tsx` y
`AiChatWindowApp.tsx`) las quita **solo de
memoria**, nunca borra: la recarga no puede hacerlo porque `loadNotes` ignora un resultado vacío con
notas en el store — ver `sync.md` "Archivo local"), `snippets-updated` (sin payload — otra ventana
guardó `snippets.json`), `agent-tasks:changed` (dirPath — el `agent.md` de esa carpeta de nota cambió
en disco: lo escribió el CLI, un pull o la propia app (`dismiss`/`maintain`/cifrado). El watcher **no**
emite `notes-updated` por ese fichero: no es parte de la nota que tiene el editor; si lo escribió otro
proceso, sí lo pasa al catch-up en vivo que lo sube — `.agents/context/sync/edge-cases.md` § "Catch-up en vivo de cambios externos". Lo escucha
`agentTasksStore`, que relee los bloques de esa nota si algún editor de la ventana la muestra),
`agent-tasks:settings-changed` (los ajustes `agentTasks` saneados — los cambió Ajustes → Agent tasks en cualquier
ventana; así el interruptor aplica al momento en los editores abiertos, stickies incluidas), `agent-remote:changed`
(sin payload — cambió el anfitrión de "Run en otro equipo" o la lista `remoteHosts`: `agentRemoteStore` vuelve a leer), `groups-updated` (sin payload — el watcher vio `groups.json` / `folders.json` /
`note-order.json` escritos FUERA de la app, p. ej. por el CLI; `App.tsx` (principal y sticky) y
`SectionWindowApp.tsx` recargan solo `groupsStore.loadGroups()`), `update:download-progress` (percent),
`update:installing` (fase de instalación, post-descarga),
`gpu:status-changed` (`GpuStatus` — solo cuando cambia: `gpu-info-update` o muerte del proceso GPU; `useGpuAcceleration` vuelve a sondear WebGL con él),
`window:visibility` (boolean — solo la ventana principal, en `show`/`hide`/`minimize`/`restore`: `isVisible() && !isMinimized()`; con `backgroundThrottling: false` `document.hidden` nunca cambia, así que `BrainScene` para su bucle con esto vía `onWindowVisibility`),
`sync-auth-complete`, `sync:push-state` (`'pushing'|'idle'`), `sync:status-changed`,
`account:status-changed` (broadcast del status público de la cuenta a todas las ventanas; main lo emite
DESPUÉS de reescribir `settings.aiLlm.active` si toca, y `App.tsx` / `AiChatWindowApp.tsx` recargan la
config LLM del chat con él),
`cloud:status-changed` (broadcast del status público de NoteFlow Cloud — mismo shape que `cloud:get-status`),
`ai:reindex-progress` (`{done,total}`), `ai:index-state` (estado del índice),
`ai:index-stale` (`{stale,count}` — índice por detrás de las notas; OJO: no es lo mismo que `ai:index-state`),
`ai:llm-presets-changed` (sin payload — cambió el catálogo de modelos de NoteFlow AI, se conectó/desconectó una suscripción
o se apagó/encendió el asistente; `App.tsx` y `AiChatWindowApp.tsx` recargan presets + config si ya estaban cargados),
`ai:chat-delta` (`{requestId,delta}`), `ai:chat-sources` (`{requestId,sources}`),
`ai:chat-done` (`{requestId,aborted?}`), `ai:chat-error` (`{requestId,error}`),
`ai:chat-tool-call` (`{requestId,toolCallId,name,input,label}` — `label` es la frase en presente
"qué está haciendo" con el objetivo resuelto a título por `agentTools.describeAction`, mostrada en la
fila de actividad mientras la tool corre), `ai:chat-tool-result`
(`{requestId,toolCallId,status,summary,undoable?}` — `undoable` = main guardó un snapshot para
deshacerla), `ai:chat-confirm-request`
(`{requestId,toolCallId,name,input}` — tool destructiva esperando confirmación),
`ai:flush-edits` (`token` — a la ventana principal: escribir los guardados con debounce antes de que un
turno de chat o un undo lea notas; responde `ai:flush-edits-done`), `ai:chat-window-returned`
(`handoff | null` — a la principal: vuelve la conversación de la ventana de chat), `ai:chat-window-command`
(a la principal), `ai:chat-window-editor-target`, `ai:chat-window-request-close` y `ai:chat-window-ask`
(a la ventana de chat).

**Eventos internos del renderer** (`window.dispatchEvent(new CustomEvent('noteflow:…'))`, sin IPC):
la familia `noteflow:open-*` la atiende `TitleBar.tsx` para abrir Ajustes en una sección.
`noteflow:open-settings` es la genérica: `detail {section, intent?}` abre esa sección del
`SettingsModal` (con `initialIntent`); la usa el panel de historial de versiones para llevar a Ajustes
→ Sync en el detalle de NoteFlow Cloud (`{section: 'sync', intent: {offer: 'cloud'}}`: su plan, o el
desbloqueo de claves), tanto desde la oferta sin Cloud como desde el estado de claves bloqueadas.

## Modelo de almacenamiento

**Notas y datos sincronizables** viven en el dir de notas (todo se sube a GitHub si hay sync):

| Plataforma | Ruta |
|---|---|
| Windows | `~/noteflow-notes/` |
| Linux | `~/.local/share/noteflow-notes/` (XDG; migración automática desde `~/noteflow-notes` y `~/scratch-notes`) |
| macOS | `~/noteflow-notes/` (mismo fallback que Windows — **deliberado**: mantiene paridad con el CLI y deja las notas visibles en el home) |

Contenido del dir de notas:
- `<slug>-<id>/` — **una carpeta por nota** (`note.md` + un `.md` por sección; ver `note-format.md`).
- `.noteflow-format` — marcador de versión del formato (`2`).
- `groups.json` — definición de grupos (`{id,name,color,order,archived?}`; `archived?` oculta el
  grupo y sus notas salvo con "Show archived").
- `folders.json` — definición de carpetas (subcarpetas de grupos): array `NoteFolder[]`
  (`{id,name,groupId,order,icon?}`). `order` = posición dentro de su grupo (ascendente; el usuario la
  cambia arrastrando carpetas en el sidebar o en la vista de contenido → `groupsStore.reorderFolders`). `icon?` = clave del set curado de `src/lib/folderIcons.ts`
  (ausente o desconocida → icono de carpeta por defecto); se escribe tal cual (sin campo `icon`
  cuando vuelve al predeterminado). CLI, tools de la IA y móvil hacen `{...f, name}` al renombrar, así
  que conservan campos que no conocen: añadir campos opcionales aquí es compatible en ambos sentidos.
- `section-colors.json` — mapa `nombreSección(normalizado) → color`: una CSS var del tema (`--accent`…)
  **o** un hex libre `#rrggbb` (ver "Color de grupos y secciones" en `patterns.md`). No reintroducir un
  validador var-only en `sanitizeSectionColors`: borraría los colores personalizados del usuario al guardar.
- `note-order.json` — orden manual de notas por contexto (`Record<contextKey, string[]>`); contextKey: `'ungrouped'`, `'group:<id>'`, `'folder:<id>'`, `'favorites'`. Gestionado desde `groupsStore` (`noteOrder`, `setContextNoteOrder`).
- `templates.json` — array de plantillas de nota (`NoteTemplate[]`: `{id,name,title,sections,createdAt}`). Gestionado desde `templatesStore`. Crear nota desde plantilla regenera ids de sección y usa `createPopulatedNote`; "Save as template" en el menú ⋯ del editor captura título + secciones (oculto si la nota está cifrada y bloqueada). UI en Settings → Templates.
- `snippets.json` — fragmentos del botón del toolbar: **array plano** en orden de visualización de
  `Snippet` (`{id,name,content,createdAt,isDefault?: true}`); el por defecto es el marcado (si no hay,
  el primero). Array de objetos con id → Cloud lo **fusiona por id** como `templates.json` (si dos
  dispositivos marcan uno cada uno, el saneador deja solo el primero). El saneador de main conserva claves
  desconocidas de cada ítem (compatibilidad hacia delante). No va en `ui-settings.json` porque el móvil
  re-sanea ese fichero y borraría la clave. Sintaxis y decisiones en `.agents/context/editor/editing.md` § "Editor: fragmentos".
- `ui-settings.json` — apariencia (tema, último tema oscuro/claro `lastDarkThemeId`/`lastLightThemeId`
  para el Light / Dark del ⋯ del footer, fuente de app, acento, colores del editor) + ajustes del
  editor (tamaño/familia de fuente, ancho legible, índice flotante `showToc`, tareas marcadas al final
  `moveCheckedToBottom`, riel de progreso de las checklists `showTaskProgress`, qué abre el clic del
  sidebar en una nota con varias secciones `noteClickOpens: 'editor' | 'overview'`) y el interruptor de
  **tareas con agentes** (`agentTasks: { enabled }`, desde 2026-12-06; solo esa clave: el resto de
  `agentTasks` sigue en `settings.json`) sincronizados entre
  dispositivos. Formato y saneado/merge en `electron/uiSettings.ts` (módulo puro, tests en `tests/electron/uiSettings.test.ts`).
  **Espejo en noteflow-mobile** (`noteflow-mobile/src/core/uiSettings.ts`): su saneador también descarta claves
  desconocidas y el móvil re-sanea el fichero antes de cada escritura (`appearanceStore`), así que un
  campo nuevo que no se porte allí se borra en cuanto el móvil guarda su apariencia (p. ej. un cambio de
  acento). Todo campo nuevo del esquema hay que añadirlo en los dos. **Estado del espejo (2026-11-17):**
  el móvil conoce todas las claves actuales salvo `editor.showTaskProgress` (ver abajo) y
  **`editor.noteClickOpens`** (2026-11-17, **pendiente de portar**): hasta entonces cualquier escritura de
  apariencia desde el móvil la borra y los desktops vuelven a `'editor'` (el predeterminado) en su
  siguiente arranque. **`agentTasks.enabled`** (2026-12-06) se está portando al móvil en paralelo con el
  mismo contrato; mientras el móvil instalado no lo conozca, una escritura suya lo borra y los desktops
  caen a su copia local (ver el tri-estado de abajo). El centinela `'text'` de `accent`/`editorColors.*` (color
  "texto" adaptativo) y `lastDarkThemeId`/`lastLightThemeId` llegaron en `09b9e28` (2026-11-14, publicado
  en la prueba cerrada 5, 1.0.0). `editor.moveCheckedToBottom` llegó en `9345c7d` (2026-11-16), **aún sin
  publicar**: hasta la siguiente versión del móvil, una escritura de apariencia desde el móvil instalado lo
  borra y los desktops vuelven al valor por defecto (desactivado) en su siguiente arranque
  (`reloadUiSettings` conserva el valor en memoria si la clave falta). `editor.showTaskProgress`
  (por defecto **activado**) es posterior y el móvil **aún no lo conoce**: hasta portarlo a su saneador,
  una escritura de apariencia desde el móvil lo borra y un "desactivado" vuelve a activado. Los
  **desktops anteriores** a cada cambio siguen borrando esas claves en cualquier escritura de `ui-settings.json` — detalle en **Color
  "texto" adaptativo** (sección "Colores del editor") y "Light / Dark recuerda el último tema de cada
  tipo" de `patterns.md`.
  Claves de override tri-estado: AUSENTE = nunca escrita (los stores caen a las fuentes legacy
  locales y hacen seed una vez), `null` = override borrado explícitamente ("sigue al tema"),
  string = valor. `agentTasks.enabled` es tri-estado **sin `null`**: AUSENTE = se usa
  `settings.json` → `agentTasks.enabled` (y main siembra el fichero con él **solo si es `true`**, una vez
  por arranque, tras el primer pull bueno o sin sync configurado); `true`/`false` = el valor sincronizado,
  que gana al local. Main iguala la copia local al valor sincronizado siempre que el fichero tenga uno (al arrancar y en cada cambio del fichero). Los stores (`themeStore`, `editorSettingsStore`) siguen dual-escribiendo las
  fuentes legacy (settings.json / localStorage) por compatibilidad con downgrade. NO se
  sincronizan: escala de UI (`noteflow-ui-scale`, localStorage), estilo de las secciones en las filas
  del sidebar (`noteflow-sidebar-sections`: ausente = mapa plegado, `'row'` = fila con scroll;
  localStorage) ni idioma (por dispositivo).

> El dir es configurable desde Settings → "Choose notes directory".

**Ajustes locales (NO se sincronizan)** en `settings.json` (nota: `theme` sigue aquí como
dual-write legacy — la fuente sincronizada es `ui-settings.json` del dir de notas):
- **Windows:** `%APPDATA%\noteflow\settings.json`
- **Linux:** `~/.config/NoteFlow/settings.json` (`$XDG_CONFIG_HOME` si está definido)
- **macOS:** `~/Library/Application Support/NoteFlow/settings.json`
- (vía `app.getPath('userData')` = `<appData>/<app.name>`, y Electron toma `app.name` del
  **`productName`** de `package.json` — `NoteFlow` —, no de `name`; comprobado: `app.getName()`
  devuelve `NoteFlow`). En Windows la carpeta aparece como `noteflow` si la creó antes el CLI: es
  la misma (NTFS no distingue mayúsculas).

> **Seguridad / modelo de amenaza.** La app cifra los secretos con `safeStorage` (base64 solo
> como fallback si el SO no lo ofrece). El **CLI** comparte este fichero **solo en Windows**: usa
> `%APPDATA%\noteflow` (= `NoteFlow`, sin distinguir mayúsculas) y en Linux/macOS
> `${XDG_CONFIG_HOME:-~/.config}/noteflow`, que en Linux es **otra** carpeta que `~/.config/NoteFlow`
> (sistema de ficheros sensible a mayúsculas) — así que allí la app y el CLI no comparten
> `githubSync`, y `status --json` lee el de la app aparte para la pista `desktopApp` (ver
> `.agents/context/cli/core.md` § CLI). Como un
> proceso Node no tiene `safeStorage`, guarda su token de GitHub (`githubSync.encryptedToken`, scope
> `repo`, o la copia `cliGithubToken` que escribe la app con "Connect the CLI too") y su refresh token
> de Cloud (`cliAccount.refreshToken`) **solo en base64**. Lo que los
> protege es el permiso del fichero: en Linux/macOS el CLI deja `settings.json` en **`0600`**
> (`restrictSettingsPerms()` al arrancar cualquier comando + `writeSettings`). Se protege frente a
> otros usuarios locales, no frente a procesos del mismo usuario (el criterio de `gh` / `~/.ssh`).
> Los writers de la app (`writeSettings` en `main.ts`, `githubSync.ts`, `account.ts`, `cloudSync.ts`,
> `cloudKeys.ts`, y `cliConnect.ts` sobre el `settings.json` del CLI) escriben todos vía `writeSettingsFile` (`electron/settingsFile.ts`), y leen
> vía `readSettingsFile`. El CLI aplica las mismas dos reglas en su `readSettings`/`writeSettings`:
> - **Escritura atómica:** tmp en el mismo dir creado en **`0600`** (`flag: 'wx'`) + `rename` sobre el
>   destino (un symlink se resuelve con `realpath` y se escribe a través). Otro proceso nunca lee el
>   fichero truncado o a medias. En Windows un `rename` rechazado (EPERM/EBUSY/EACCES, otro proceso o
>   un antivirus lo tiene abierto) se reintenta unas veces y, si sigue, se escribe in-place (con
>   `chmod` previo en POSIX). El tmp se borra siempre. En POSIX el fichero queda owner-only también
>   cuando lo crea la app; un tmp que no naciera en `0600` desharía ese endurecimiento.
> - **Nunca escribir un `{}` falso:** fichero ausente (ENOENT) → `{}` normal. Fichero que **existe**
>   pero no se lee/parsea → se reintenta (5 × 25 ms, por si un writer antiguo lo tiene a medias); si
>   sigue ilegible, la lectura devuelve `{}` **marcado** (símbolo `noteflow.settingsUnreadable`,
>   enumerable para que `{ ...settings, clave }` lo herede): sirve para leer valores por defecto,
>   pero `writeSettingsFile` lo rechaza (`SettingsUnreadableError`; `main.ts` lo registra en consola
>   en vez de lanzar, porque muchos de sus writers van en handlers de eventos; el CLI sale con error).
>   Antes de esto, cualquier read-modify-write que leyera mientras el otro proceso tenía el fichero
>   truncado guardaba `{ suClave }` y borraba todo lo demás (`agentTasks`, `ai`, `aiLlm`, `language`…).
> - **Recuperación de un fichero corrupto (solo la app):** si el contenido ilegible fue **idéntico** en
>   todos los reintentos (mismos bytes, mtime y tamaño: no es una escritura en curso), se considera
>   corrupto: se renombra a `settings.json.corrupt-<ISO con ':'/'.'→'-'>` (mismo dir, sigue en
>   `0600`), se registra la ruta de la copia en consola y a partir de ahí el fichero cuenta como
>   ausente (`{}` normal, que sí se guarda) — la app arranca limpia en vez de rechazar todas las
>   escrituras para siempre. Un contenido que cambió entre intentos sigue siendo transitorio (`{}`
>   marcado, escritura rechazada, se relee la próxima vez). Un veredicto "ilegible" que se mantiene
>   (error de lectura, copia que no se pudo mover) se **cachea por mtime + tamaño**: el mismo fichero
>   roto no vuelve a pagar los reintentos (los IPC síncronos de tema e idioma bloquean el renderer).
>   El CLI no recupera: rechaza la escritura y sale con 1.
>
> Un writer nuevo de este fichero debe usar estos helpers; los que necesitan decidir *antes* de
> escribir siguen usando `readSettingsStrict` (`null` = ilegible, sin recuperación).

Estructura de `settings.json`:
```json
{
  "theme": "carbon",
  "language": "system",
  "openAtLogin": false,
  "uiState": {
    "activeNoteId": "xyz",
    "activeSectionId": "sec001",
    "collapsedGroupIds": ["abc12345"],
    "collapsedFolderIds": ["fld001"],
    "sidebarMode": "floating"
  },
  "startupStickies": [
    { "noteId": "xyz", "sectionId": "sec001" }
  ],
  "stickyBounds": {
    "xyz/sec001": {
      "expanded": { "x": 800, "y": 120, "width": 320, "height": 380 },
      "folded":   { "x": 40, "y": 1000, "width": 130, "height": 31 },
      "isFolded": true
    }
  },
  "githubSync": {
    "enabled": true,
    "encryptedToken": "<cifrado con safeStorage o base64 fallback>",
    "owner": "username",
    "repo": "noteflow-notes",
    "repoId": 123456789,
    "lastSync": "2026-03-25T10:00:00.000Z"
  },
  "syncOrigin": {
    "github": { "repoId": 123456789, "owner": "username", "repo": "noteflow-notes", "notesDir": "<ruta absoluta del dir de notas>" },
    "cloud": { "userId": "<uuid de auth.users>", "email": "user@example.com", "notesDir": "<ruta absoluta del dir de notas>" }
  },
  "account": {
    "email": "user@example.com",
    "userId": "<uuid de auth.users>",
    "encryptedRefreshToken": "<cifrado con safeStorage o base64 fallback>",
    "entitlementsCache": { "userId": "<uuid>", "ai": true, "cloud": false, "fetchedAt": "<ISO>", "billing": true, "bundleUpgrade": true }
  },
  "cloudSync": {
    "enabled": true,
    "lastSync": "2026-07-10T12:00:00.000Z",
    "pullSeq": 18342,
    "encryptedDek": "safe:<solo si safeStorage está disponible — NUNCA base64 fallback>",
    "keysMode": "managed"
  },
  "accountRestore": {
    "identity": "user@example.com",
    "cloudEnabled": true,
    "aiManaged": true
  },
  "ai": { "enabled": false, "modelId": "..." },
  "aiLlm": {
    "active": "anthropic",
    "lastByoProvider": "ollama",
    "byPreset": {
      "anthropic": { "model": "claude-opus-4-8", "encryptedApiKey": "<safe:...>" },
      "ollama":    { "baseUrl": "http://localhost:11434/v1", "model": "..." }
    }
  },
  "aiManagedCatalog": {
    "models": [{ "id": "deepseek/deepseek-v4.1-flash-1017", "costIndex": 1, "images": true, "recommended": true }],
    "updatedAt": "2026-10-24T10:00:00.000Z"
  },
  "aiAutocomplete": { "enabled": false },
  "aiProfile": { "completedAt": "2026-06-14T10:00:00.000Z", "noteId": "abc12345" },
  "whatsNewSeen": ["sections", "kanban", "links-palette"],
  "agentTasks": {
    "enabled": false, "onFinish": "review", "staleMinutes": 90, "discardAfterDays": 30,
    "launch": "terminal", "agent": "claude", "agentCommand": "", "agentUrl": "", "batchMode": "parallel",
    "models": { "claude": "claude-opus-5-5" },
    "efforts": { "claude": "high" },
    "folders": { "abc12345": "C:\\Users\\me\\projects\\website" },
    "approved": ["<sha256 de 'command\\n' + el comando aprobado>"],
    "remote": {
      "enabled": true, "hostId": "a1b2c3d4e5", "name": "Office PC", "permissions": "edits",
      "pairs": [{ "id": "0badc0de", "label": "Phone", "secret": "<64 hex>", "createdAt": "2026-12-02T10:00:00.000Z" }],
      "consumed": ["<runSig ya ejecutadas, máx. 500>"]
    }
  },
  "remoteHosts": [{ "hostId": "f00dfeed11", "name": "Laptop", "pairId": "12345678", "secret": "<64 hex>", "pairedAt": "2026-12-02T10:00:00.000Z" }],
  "welcomeNoteSeeded": true,
  "aiChatWindow": { "bounds": { "x": 1200, "y": 120, "width": 440, "height": 680 } }
}
```

> **`agentTasks`** (tareas para agentes, `note-format.md`): `enabled` (la interfaz de la feature; `false`
> por defecto; **desde 2026-12-06 la fuente es `ui-settings.json` → `agentTasks.enabled`, sincronizada**:
> aquí queda la copia local, que solo se lee si el fichero sincronizado no tiene la clave y que main
> iguala al valor sincronizado cuando el fichero tiene uno, también al arrancar), `onFinish` (`check` | `review`; **por defecto `review`** desde 2026-11-23, antes `check`:
> ausente o basura se lee `review`; como `batchMode`, solo se escribe cuando el usuario lo elige),
> `staleMinutes` (minutos sin señal para "sin señal") y
> `discardAfterDays` (días tras los que se descarta un bloque terminado; `0` = nunca). **Run** (lanzar
> un agente desde la app): `launch` (`terminal` | `claude-desktop` | `codex-app` | `opencode-app` | `custom-url`), `agent`
> (`claude` | `codex` | `gemini` | `opencode` | `custom`), `agentCommand` (plantilla del comando
> personalizado: `{prompt}` / `{promptFile}`), `agentUrl` (plantilla del enlace personalizado:
> `{prompt}` / `{folder}`), `batchMode` (`sequential` | `parallel`: cómo hace un agente **varias**
> tareas enviadas juntas — una detrás de otra en su sesión, o un subagente por tarea a la vez; afecta
> al prompt copiado y, en terminal, se pasa a `noteflow run` como `--parallel`; con una tarea no cambia
> nada. **Por defecto `parallel`** (desde 2026-11-22; antes `sequential`): ausente o basura se lee
> `parallel` y solo un `sequential` escrito lo cambia — como la clave solo se escribe cuando el usuario
> la toca, quien eligió *One after another* lo conserva), `models` (`{ claude?, codex?, gemini? }`: el modelo con el que arranca cada agente en terminal —
> ausente = el predeterminado del agente; solo esas claves y nombres que cumplan `AGENT_MODEL_RE`, el
> resto se descarta; un patch lo **fusiona por agente**; main lo pasa a `noteflow run` como `--model`), `efforts`
> (`{ claude? }`: el esfuerzo con el que arranca Claude Code en terminal — `low` | `medium` | `high` | `xhigh` |
> `max`, ausente = el suyo; cualquier otro valor o clave se descarta; se fusiona por agente como `models`;
> main lo pasa como `--effort`) y `folders` (`{ [noteId]: ruta }`: la carpeta del proyecto de cada nota —
> no pasa por el saneador ni viaja al renderer con los ajustes: tiene sus IPC `agent-run:*-folder` y `agent-run:list-folders`) y
> `approved` (hashes de los comandos/enlaces **personalizados** que el usuario aprobó en el diálogo
> nativo). **`folders` y `approved` solo los escribe main tras un diálogo nativo:** ningún IPC del
> renderer puede escribirlos (`agent-tasks:set-settings` ignora esas claves). `remote` (este equipo como
> **anfitrión** de "Run en otro equipo": `enabled`, `hostId` —10 hex, se crea una vez—, `name`,
> `permissions` `edits` | `all`, `agent` —`same` (el de *Run with*) o un agente de terminal desatendido—,
> `pairs` —un secreto de 32 bytes por dispositivo— y `consumed` —firmas ya
> ejecutadas, FIFO de 500—): `agent-tasks:set-settings` tampoco lo copia; `enabled`/`name`/`permissions`/`agent`
> se cambian solo con `agent-remote:set`, y `pairs`/`hostId`/`consumed` solo los escribe main
> (`agent-remote:pair`/`unpair` y la ronda del anfitrión); ningún IPC devuelve un secreto salvo el código
> de un par recién creado, una vez. Las
> claves de lanzamiento (y `onFinish`, `batchMode`, `commit`, `models` y `efforts`) solo existen en el fichero cuando el usuario las ha tocado (`enabled`, `staleMinutes` y `discardAfterDays` se escriben en cada cambio). El **CLI** lee
> `onFinish`, `staleMinutes`, `agent` y `agentCommand` de esta misma clave (no `batchMode`, `models` ni `efforts`: le llegan como `--parallel`, `--model` y `--effort`) (en Windows comparte fichero
> con la app; en macOS/Linux y con `npm run dev` no, y entonces la app se los pasa a `noteflow run` por
> `--agent`). En la app: Ajustes → **Agent tasks** (`staleMinutes` no tiene
> control). Los temporales de un *Run* (contexto/prompt y script lanzador) viven en `userData/tmp/`
> (`agent-run-*`, se limpian solos). Saneador puro
> `sanitizeAgentTaskSettings` (`electron/agentTasks.ts`); la clave puede no existir (= valores por
> defecto) y, como el resto, sobrevive a cualquier escritura de `settings.json`: todos los módulos leen
> el fichero entero, cambian su parte y lo vuelven a escribir.
>
> **Importante:** grupos/carpetas/colores de sección NO están en `settings.json` — están en
> archivos JSON dentro del dir de notas para poder sincronizarse entre dispositivos. El **historial
> de chats** vive en `userData/ai-chats.json` (local, no se sincroniza); las **API keys del LLM** se
> cifran por proveedor en `settings.aiLlm.byPreset[*].encryptedApiKey` (nunca cruzan al renderer).
> `aiManagedCatalog` es la **caché** del catálogo de modelos de NoteFlow AI que sirve el proxy
> (`GET /models`); no es configuración del usuario (su modelo elegido sigue en `aiLlm`) y nunca se
> pisa con una descarga fallida o inválida (ver `ai.md`).
> `aiAutocomplete.enabled` es el interruptor del **autocompletado con IA** del editor: local a
> propósito (es una decisión de privacidad por dispositivo — activa el envío del texto cercano al
> cursor, del título de la nota y de los nombres de sus secciones a NoteFlow AI), apagado por defecto (ver `.agents/context/ai/autocomplete.md` § "Autocompletado con IA").
> `uiState` es estado de UI **local** de este dispositivo (`getUiState`/`setUiState`; el handler
> fusiona el patch tal cual, sin sanear: el renderer valida al leer): nota/sección activas, grupos y
> carpetas colapsados y `sidebarMode` (`'pinned'` | `'floating'`, ausente = fijado; ver `patterns.md`
> "Sidebar flotante").
> `syncOrigin` = **origen del dir de notas** por backend: el remoto con el que este dispositivo
> reconcilió por última vez sus notas (GitHub: `repoId` numérico de la API — sobrevive a renombrados —
> + `owner`/`repo`; Cloud: `userId` + `email` como etiqueta). Opcionales: `stale: true` (las notas en
> disco las sustituyó el "usar solo las de…" del OTRO backend) y `notesDir` (el dir de notas que
> describe el registro; ausente = el dir por defecto — un registro solo cuenta para su dir). Lo escriben
> la app y el CLI con read-modify-write sobre el fichero; **`disconnectGitHub` no lo borra**. Un cambio
> de identidad (o un registro `stale`) con notas sincronizables en disco bloquea el sync de ese backend
> hasta que el usuario elige (ver `sync.md` "Origen del dir de notas"). `githubSync.repoId` = id numérico del repo conectado (se guarda al conectar; las
> conexiones anteriores lo reciben en su siguiente pull).
> Las **copias locales** de "Usar solo las notas del remoto" viven en `userData/notes-archive/<etiqueta>-<ISO
> con ':'→'-'>/` (`manifest.json` + `notes/` con las carpetas de nota y los json movidos) — fuera del dir
> de notas, nunca se sincronizan ni se borran solas (`electron/notesArchive.ts`).
> Los **journals de sync** viven en `userData/sync-state.json` (GitHub) y
> `userData/cloud-sync-state.json` (NoteFlow Cloud) — estado LOCAL del dispositivo, nunca en el dir
> de notas; atómicos, con copia `.bak`. Llevan además una **copia** de las bases (`sharedBases: true`)
> para una versión anterior: las bases de verdad (de qué versión del remoto desciende cada fichero del
> disco) están en el **almacén compartido con el CLI**, en el dir de ajustes del CLI (abajo; `sync.md` §
> "Modelo del sync"). Los textos de base de Cloud de la app, en `userData/cloud-base-content/<sha-256>`.
>
> **Dir de ajustes del CLI** (`%APPDATA%\noteflow` en Windows — el mismo que el `userData` de la app
> instalada —, `$XDG_CONFIG_HOME/noteflow` o `~/.config/noteflow` en el resto, **también en macOS**): además
> del `settings.json` del CLI, lo comparten la app y el CLI para su coordinación, sin sincronizarse nunca:
> `sync-bases/<clave>/` (el almacén de bases por dir de notas, backend y repo/cuenta: `state.json` +
> `.bak` + `content/`), `agent-locks/` (locks por nota — también los de cada JSON de raíz y del almacén
> —, marcas `<carpeta>.<token>.sending` de los envíos en curso y `<carpeta>.<token>.claim` de claims sin
> confirmar). Del CLI: `cli-github-state.json` (diario de GitHub: `pendingUpserts`, `pendingDeletes`,
> `pendingDirDeletes`, `emptyFileRepairDone`, y una copia de las bases), `cli-cloud-state.json` (copia de
> las bases de Cloud; el diario de Cloud va en `settings.cliCloud`), `cli-cloud-base-content/` (textos de
> base de Cloud del CLI), `github-metadata-backups/` y `cloud-metadata-backups/` (copias de JSON de raíz
> que un pull sustituyó) y `agent-reports/` (informes de un `task finish` rechazado). La app lee de ahí
> los `.sending`, el `pendingDirDeletes` del CLI y sus `pendingUpserts` de Cloud. El **log de actividad** vive en `userData/activity-log.json` (local, NO se sincroniza,
> fichero aparte para no engordar `settings.json`): `{version: 1, days: {'YYYY-MM-DD' (día local):
> noteId[]}}` con los ids (sin duplicados; nunca títulos ni contenido) de las notas que el usuario
> editó cada día en ESTE dispositivo; se podan los días de más de 120 en cada escritura. Lógica
> pura en `electron/activityLog.ts`; se escribe con tmp + rename como `settings.json`, pero sin el
> `0600` (no guarda secretos).
> Las **notas vinculadas** (archivos de texto externos editados en su sitio) guardan su estado en
> `userData/linked-notes.json` (`{version: 1, notes: [{id: 'lnk:…', path, title, group?, folder?,
> favorited?, archived?, isRawMode?, aiHidden?, created, updated, known?: {hash, size, mtimeMs},
> transient?: true}], order: {contextKey: id[]}}` — `order` = listas completas del orden manual de los
> contextos con alguna vinculada, que nunca van a `note-order.json`; `transient` = abierta desde el sistema
> ("Abrir con NoteFlow") y no mantenida: se descarta al cerrarla y al arrancar (salvo con borrador), sin sitio en
> el orden ni índice de IA; sin el campo = permanente (registros anteriores incluidos); saneado al leer por
> `sanitizeLinkedRegistry`; tmp + rename, sin secretos),
> una **caché del último contenido conocido** por nota en `userData/linked-notes-cache/<id>.md` (para seguir
> mostrándola si el archivo falta o mientras se lee al arrancar) y, mientras tenga cambios sin escribir
> (conflicto, archivo de solo lectura o ausente), un **borrador** `<id>.draft.json` (`{body, baseHash}`).
> Local, NO se sincroniza, y nada de esto va al dir de notas (ver `.agents/context/notes/linked.md` § "Notas vinculadas").
> `aiChatWindow.bounds` = tamaño/posición de la ventana de chat despegada (se guarda al cerrarla;
> la posición se descarta si ya no cae en ninguna pantalla). El ancho del sidebar de chat del editor va
> en `localStorage` (`noteflow-ai-chat-width`), no aquí.
> `whatsNewSeen` = ids de las diapositivas del tour "What's new" que ESTE dispositivo ya mostró
> (unión, deduplicada y saneada en main por `electron/whatsNewSeen.ts`); decide qué sale en el popup
> de arranque — ver `patterns.md` → "Tour What's new".
> `welcomeNoteSeeded` = la decisión de la **nota de bienvenida** ya se tomó en este dispositivo (se
> creara o no). Al arrancar, tras la migración v1→v2 y antes del pull inicial y del watcher,
> `seedWelcomeNoteIfFirstRun()` (`main.ts`, decisión pura `planWelcomeNote` en `electron/welcomeNote.ts`)
> crea la nota solo en una **instalación nueva**: `settings.json` **no existe** todavía (nada lo escribe
> antes en el arranque; comprobado — es la señal fiable, porque la clave es nueva y ningún usuario existente
> la tiene), el dir de notas no tiene ninguna nota (carpeta con `note.md` ni `.md` suelto; dir ilegible =
> "tiene notas"; el listado se reintenta como en `fs:read-all-notes` —6 × 800 ms— salvo si este arranque
> acaba de crear el dir, que está vacío seguro) y no hay GitHub Sync ni Cloud con `enabled: true`. Un
> `settings.json` existente sin la clave = usuario que actualiza → solo se escribe la clave (un `readdir`
> vacío transitorio de Windows al arrancar no puede colarle la nota). En cualquier caso distinto de crear
> solo se escribe la clave, así que no se recrea si el usuario la borra. En Windows el CLI comparte
> `settings.json`: quien usó el CLI antes de instalar la app tampoco la recibe. Un `settings.json` que
> existe pero no parsea no se toca (escribirlo lo borraría): la decisión espera a un arranque en que se
> lea bien. Si falla escribir la nota, se borra
> la carpeta a medias y no se apunta la clave; solo se reintenta si en el siguiente arranque `settings.json` sigue sin existir (lo normal es que otro código ya lo haya escrito durante la sesión, y entonces solo se apunta la clave). La nota es **solo-local**
> (`localOnly: true`, ver `sync.md` "Notas solo-locales"), con el contenido en el idioma de la UI de ese
> momento y las teclas de la plataforma (⌘/⌃ en macOS).
> `accountRestore` es una activación pendiente de las features de pago, **sin secretos** (email +
> dos booleanos): la escribe el sign-out (qué tenía activo la sesión que cerró) y el sign-in cuando
> las entitlements aún no se conocen ("activar lo que resulte pagado"); se consume cuando llegan.
> Un nuevo login lo sustituye (ver `.agents/context/cloud/overview.md` § 4 "Cerrar sesión" → "Al iniciar sesión").
