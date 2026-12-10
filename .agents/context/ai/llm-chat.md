# LLM, chat y segundo cerebro

## LLM / chat / segundo cerebro — Fase 3 (`electron/ai/llm/`, `src/components/AiPanel/`)
Capa de **LLM** sobre el índice, independiente del flag de embeddings. **Dos interruptores:**
(1) `settings.ai.enabled` (embeddings) habilita RAG + aristas de contenido; (2) `settings.aiLlm`
(proveedor configurado) habilita chat/generación. El chat funciona sin (1) pero **sin contexto**.
`settings.aiLlm.disabled` apaga (2) entero sin tocar (1) — ver § «Asistente desactivado» abajo.

- **El LLM corre en el proceso main**, NO en el `aiWorker` (que sigue solo embeddings+SQLite). La
  API key se cifra por proveedor con `safeStorage` y **nunca llega al renderer** (solo `hasKey`).
- **Suscripciones externas** en Ajustes → IA → Tu suscripción. Los presets de texto `chatgpt`,
  `claude-plan` y `copilot` comparten la interfaz `LlmProvider`. Conectar y seleccionar el proveedor
  son acciones independientes. El chat y la generación explícita del perfil usan el proveedor activo.
  El autocompletado sigue usando el proxy de NoteFlow AI. El proceso principal conserva las credenciales
  fuera del directorio de notas; la interfaz recibe el estado de conexión y los modelos disponibles.
  - **ChatGPT:** OAuth en el navegador (PKCE, nonce y callback de loopback), registro por equipo/cuenta,
    tokens cifrados con el llavero, renovación y revocación. Usa el catálogo de la cuenta y Responses API
    con streaming. Ajustes permite elegir otra cuenta y el chat enlaza a su consumo.
  - **Claude:** binario oficial de Claude Code instalado por el usuario, con sesión de claude.ai.
    Cada turno se inicia en un directorio temporal, con herramientas nativas, personalizaciones
    y MCP desactivados. Recibe el contexto por stdin. Una solicitud de acción delimitada por un
    identificador aleatorio por turno vuelve al despachador de NoteFlow, que aplica sus confirmaciones.
  - **Copilot:** autorización por dispositivo en GitHub para una cuenta con acceso a Copilot. El
    SDK oficial usa esa autorización específica. Las operaciones sobre notas pasan por NoteFlow.
  - **IPC:** `ai:llm-link-subscription` conecta o desconecta en el equipo y `ai:chatgpt-accounts`
    lista las identidades públicas guardadas. Se emite `ai:llm-presets-changed` en todas las ventanas.
- **Proveedores (presets, `electron/ai/llm/presets.ts`):** transportes de API —
  `anthropic` (SDK oficial `@anthropic-ai/sdk`, `messages.stream`) y `openai` (fetch SSE a
  `/chat/completions`). Presets: **NoteFlow AI** (gestionado, primero de la lista en `PRESETS`),
  Anthropic, OpenAI, DeepSeek, MiniMax, Moonshot, OpenRouter, Ollama (local), Custom. **Cada preset
  guarda su propia key/modelo/baseUrl** (`aiLlm.byPreset`) → cambiar de proveedor no mezcla
  credenciales. `baseUrl` editable salvo Anthropic y NoteFlow AI. El preset `noteflow` no usa API
  key: su credencial es un access token fresco de la cuenta por request (`resolveConfigAsync`;
  detalle en `.agents/context/monetization/managed-ai.md` § 3). `presetOf()` con id desconocido cae en
  `anthropic`, no en `PRESETS[0]`. **Modelo efectivo** (`effectiveModel`, `llm/index.ts`): el
  guardado o, si no hay, `suggestedModels[0]`; en los presets con **catálogo curado** (los que
  llevan `modelMeta` — hoy solo `noteflow`, cuya lista rota y cuyo proxy rechaza lo que no esté en
  ella) un modelo guardado que ya no esté en `suggestedModels` **también** cae en el primero, para
  que un catálogo renovado no deje al usuario con un modelo inválido. Ese fallback es **solo en
  memoria**: `settings.aiLlm` conserva el id guardado, así que si un catálogo posterior lo vuelve a
  traer, vuelve a ser el efectivo. En los presets BYO el modelo es libre y se respeta tal cual.
- **Catálogo de modelos de NoteFlow AI (servido por el proxy, `electron/ai/llm/managedCatalog.ts`):**
  la fuente de verdad es la tabla Supabase `public.ai_models` (migraciones 0012 + 0013), que el proxy
  sirve en `GET <ai-proxy>/models` en formato lista OpenAI **con metadatos por entrada** (`cost_index`,
  `images`, `recommended` — `GET /models` nunca expone los precios). `cost_index` = cuántas veces
  más rápido que el modelo recomendado gasta un mensaje típico la asignación mensual (entero ≥ 1; lo
  calcula el proxy — ver `.agents/context/monetization/managed-ai.md` § 3 "Cuota por coste real"). Main lo descarga (`llm.fetchManagedCatalog`, con el access token de la cuenta) en
  segundo plano cada vez que la cuenta cambia de estado con el plan usable (`handleAccountStatusChanged`
  con `isManagedAiUsable`: cubre el arranque —el refresh de entitlements diferido de `initAccount`
  emite un cambio de estado—, el inicio de sesión y la llegada de entitlements) y en cada lectura de
  `ai:llm-presets` (al abrir el asistente o Ajustes → IA), con **throttle de 10 min tras un éxito** y
  single-flight; y **forzado** por `ai:llm-list-models` con `noteflow` (la UI ya no ofrece "Load" en el catálogo curado) y
  cuando el chat recibe un 400 `model_not_allowed` del proxy (`friendlyChatError`: el modelo se
  retiró en el servidor pero seguía en la caché — así solo falla ese mensaje). Un 401 al descargar
  invalida el access token (`invalidateAccessToken`), como el resto de llamadas a la cuenta. Lo valida (`sanitizeManagedCatalog`: **todo o nada** — un id vacío, un
  `cost_index` no numérico/≤0, un `images` no booleano, un `recommended` presente y no booleano, una
  lista vacía o >200 entradas, o un proxy muy antiguo que solo manda ids → se ignora la respuesta
  entera). Un proxy **pre-0013** (manda `quota_multiplier` en vez de `cost_index`) **sí** se adopta,
  con el multiplicador como pista de coste: así un cliente nuevo frente a un proxy sin redesplegar usa
  los modelos que ese proxy permite en vez de su respaldo (que tiene ids que el viejo rechazaría). Si
  cambió, lo persiste en
  `settings.aiManagedCatalog` (local, `userData`) y emite `ai:llm-presets-changed` (el renderer
  recarga presets + config desde `App.tsx`). Forma en `settings.json`: `{models: [{id, costIndex,
  images, recommended}], updatedAt}`; una caché escrita por una versión anterior (forma
  `quotaMultiplier`) **se ignora** sin romper (`parseStoredManagedCatalog` → null): rige el respaldo
  hasta el primer refresco, que la reescribe. **Catálogo efectivo** = el cacheado si existe, si no las
  constantes de respaldo `NOTEFLOW_AI_MODELS` + `NOTEFLOW_AI_MODEL_META` de `presets.ts`. Main lo
  siembra desde `settings.json` al arrancar (`loadManagedCatalogCache`, antes de `initAccount`).
  `llm/index.ts` lo inyecta en el preset (`livePreset` = `withManagedCatalog(presetOf(id))`), así que
  `effectiveModel`, `acceptsModel`, `providerCapabilities` (vía `toPublic`) y `ai:llm-presets`
  (`listPresets`) usan **el mismo** catálogo: un modelo nuevo aparece en el picker con su etiqueta
  (`LlmConfigView` → `ModelPicker`: nombre sin prefijo de proveedor + chip "Recommended" si
  `recommended` + chip "≈N× quota" si `costIndex >= 2`) sin release. Invariantes: refrescar **nunca** toca el modelo
  guardado (`aiLlm`), y un fallo de red / respuesta inválida **nunca** vacía ni pisa la caché buena.
  Qué pasa si el modelo guardado sale del catálogo: lo de arriba (fallback **en memoria** al primero
  del catálogo, que es el recomendado). El `replaced_by` de `ai_models` (0013) **no** llega al cliente:
  lo aplica el **proxy**, que reescribe al sucesor las peticiones a un id retirado (lo que mantiene
  funcionando los builds internos/QA de `main` anteriores al catálogo en BD —b74fad0—, con el
  catálogo hardcodeado; ninguna release pública los lleva); este cliente ni siquiera las envía,
  porque su `effectiveModel` ya cae al primero. Tests: `tests/electron/managedCatalog.test.ts`.
- **UI del proveedor (`LlmConfigView`, embebida en Settings → IA y en la pestaña "settings" del panel
  del cerebro; rediseño "lista con formulario", 2026-11):** sección **"Assistant"**
  (`SettingsListSection` de `Settings/ui.tsx`, con resumen a la derecha del título: "Answers with
  <modelo>" solo si `llmConfig.configured` — clave guardada si la necesita, modelo, y para `noteflow`
  sesión + entitlement — **y además verificado**; configurado sin verificar, "<modelo> · not tested
  yet"; si no, "Not set up"). **Verificado** (`src/lib/llmVerified.ts`, localStorage
  `noteflow.llmVerified`, compartido por todas las ventanas): por preset, la huella `modelo + URL` con
  la que pasó un "Test" (`runTest`) o llegó una respuesta del chat sin error (`onAiChatDone` de
  `aiChatStore`). Un Test fallido o guardar/quitar la clave (`edit` con `apiKey`/`clearKey`) lo borra;
  cambiar modelo o URL lo invalida por huella. `noteflow` cuenta siempre como verificado si está
  `configured` (no hay clave del usuario que pueda fallar). Es solo una pista de la etiqueta: no bloquea
  el chat, y la app **no hace llamadas propias con la clave** para comprobarla. Debajo, **un solo
  bloque con borde y cinco filas con radio** (`role="radiogroup"`): **NoteFlow AI** (etiqueta de precio
  `useOfferTag`: "€5.99/month", "In your plan" o "Add to your plan"), **Your API key** (presets con
  `needsKey`; "Free"), **Your subscription**, **Local model** (presets sin clave: Ollama, Custom; "Free")
  y **Off** (apaga el asistente; § «Asistente desactivado»). Dos estados
  **independientes**: la fila **elegida** (`view`, estado de vista) se despliega dentro de sí misma con
  un **formulario etiqueta + control** (`FormRow`: rejilla `112px | control` en Ajustes; en el panel
  estrecho del cerebro —sin `embedded`— la etiqueta va encima del control), y la fuente **en uso**
  (`llmConfig.active`, solo si `configured`) lleva la pastilla verde **"In use · <proveedor>"**
  (`StatusBadge tone="ok"`; en el panel estrecho, bajo la descripción) si está verificada, o la neutra
  **"Not tested · <proveedor>"** (con tooltip "…Press Test to check it.") si no. Una instalación nueva queda
  en Anthropic **sin clave** → "Not set up" y ninguna pastilla.
  - **Formularios:** NoteFlow AI con plan (o sin verificar → fila "Plan" con `PlanUnknownNotice`):
    **Quota** (barra + "N% of this month's AI allowance used", `usagePercent`: `used/limit` con suelo,
    100 % solo al agotarla; `GET /usage` devuelve unidades abstractas), **Model**, **Connection**.
    NoteFlow AI **sin el plan** (sin sesión, sin entitlement, o con solo Cloud): fila **Plan** con el
    precio + "View plan", que sustituye la lista por el **detalle del plan** (`PlanDetail product="ai"`,
    enlace "← AI options"; ver `.agents/context/monetization/managed-ai.md` § "Bloque de planes"); `initialOffer` (Ajustes →
    Cuenta → "View") abre ese detalle directamente. Your API key: **Provider** (`<select>` con los
    presets de clave + pista Anthropic/OpenAI-compatible), **API key** (guardada: `••••••••` ✓ "Saved"
    + "Change"/"Remove"; sin guardar: input + "Save"), **URL** (solo presets con `editableBaseUrl`),
    **Model**, **Connection**. Local model: **Server** (Ollama/Custom), **URL**, **Model**,
    **Connection**. NoteFlow AI **no aparece en ningún `<select>`**.
  - **Los campos se ven siempre, también antes de activar la fuente.** Cada edición va al **propio**
    preset mostrado con el parámetro `preset` de `ai:llm-set-config` (`aiChatStore.setLlmConfig({…,
    preset})`): main edita `byPreset[preset]` (`llm.withPresetFields`, con los guards
    `acceptsModel`/`acceptsBaseUrl` de **ese** id) y **nunca** cambia `active`, `lastByoProvider` ni la
    restauración pendiente. Las vistas de los presets no activos se leen con
    `ai:llm-get-config(preset)` (`llm.toPublicFor`; su `active` es el id del preset y no llevan
    `lastByoProvider`) y se guardan en estado local (`presetViews`); el store solo re-lee `llmConfig`
    (de main) si el preset editado es el activo. "Load list"/"Detect" y "Test" pasan también el
    `preset` (`ai:llm-list-models(preset)` / `ai:llm-test(preset)`: config resuelta en una copia en
    memoria, `llm.asActivePreset`). Mientras el proveedor elegido no sea el activo, un **pie con borde
    discontinuo** dice "The chat now uses X." (o "The chat doesn't have a model yet.") con el botón
    primario **"Use <proveedor>"** (`setLlmConfig({ active })`, el único camino que cambia de proveedor;
    con NoteFlow AI sin plan no se ofrece). Si el preset elegido no está `configured` (falta la clave
    que necesita y/o el modelo), el botón sale deshabilitado y el texto del pie dice qué falta
    (`needsKeyAndModel` / `needsKey` / `needsModel`). Los nombres de proveedor salen del `label` de main
    salvo los que son palabras y no marcas, traducidos por id en `aiPanel.provider.presetNames` (hoy
    `custom`). Cambiar el `<select>` ya **no** activa el proveedor.
  - **Model** (`ModelPicker`): desplegable propio; cada fila con radio, nombre sin prefijo de proveedor
    (`modelDisplayName`), chip de acento "Recommended" y chip "≈N× quota" amarillo desde ≈2× y rojo
    desde ≈10× (`quotaChipTone`, `src/lib/llmSources.ts`). Opciones: `modelOptions` — en un preset de
    **catálogo curado** (`preset.modelMeta`, hoy solo `noteflow`) exactamente el catálogo, sin texto
    libre ni botón de carga (main lo refresca solo: lectura de presets con throttle y el 400
    `model_not_allowed` del chat); en el resto, sugeridos + listados + el guardado, con "Type another
    model…" (texto libre) y "Load list" (con clave) / "Detect" (local). Main aplica la misma regla del
    catálogo como defensa en profundidad: `ai:llm-set-config` descarta un `model` que
    `llm.acceptsModel()` rechace.
  - **Connection:** botón "Test" + resultado en línea ("✓ Responds" o el error).
  - `view` (`AssistantRow` = `'noteflow' | 'key' | 'subscription' | 'local' | 'off'`) es **estado de
    vista**, no el proveedor activo: se resuelve **una vez** (`initialSource`) cuando la config está disponible (lazy init desde
    `useAiChatStore.getState()`, o una suscripción al store si aún no ha cargado) y **no se mueve solo**
    — que main active NoteFlow AI tras suscribirse no debe sacar al usuario de la fila en la que está
    (como `view` en `SyncPanel`). `initialOffer` → NoteFlow AI; asistente apagado → `'off'`; activo
    `noteflow` o **nada configurado** (salvo una suscripción) → NoteFlow AI; si no, la fila del preset
    activo (suscripción → `'subscription'`, `needsKey` → `'key'`, si no → `'local'`). Cada fila BYO
    apunta a un preset (`byoIds`, `byoPresetFor`): el activo si pertenece a la fila, si no
    `lastByoProvider` si pertenece, y si no el de la fila (**Anthropic** / **Ollama**). Helpers puros en
    `src/lib/llmSources.ts` (tests: `tests/lib/llmSources.test.ts`; los de main en
    `tests/electron/llmPresetEdit.test.ts`).
  - Debajo, en Ajustes → IA, la sección **"Your notes and AI"** (`Settings/AiPanel.tsx`, mismo
    formulario de etiquetas): **Local AI** (toggle; activa: "N notes" —notas sin cifrar del store— o el
    progreso/descarga del modelo, y "Reindex"), **Profile** ("Redo questionnaire" → abre el cerebro en
    la pestaña Profile y cierra Ajustes), **Autocomplete** (toggle "Beta" del autocompletado del
    editor; ver `.agents/context/ai/autocomplete.md` § "Autocompletado con IA en el editor") y **CLI skill** (toggle; en la build de la
    Store, el texto explicativo sin toggle). Local AI, Profile y CLI skill antes vivían en Ajustes →
    General. Las tareas con agentes ya no están aquí: tienen su panel, Ajustes → Agent tasks
    (`.agents/context/agent-tasks/ui.md` § "Tareas con agentes: interfaz").
- **Asistente desactivado (`settings.aiLlm.disabled`, local por dispositivo):** fila **Off** de la lista
  de fuentes (`LlmConfigView`, icono `PowerOff`). Su pie discontinuo ofrece "Turn off"
  (`setLlmConfig({ disabled: true })`); apagado, la fila lleva la pastilla neutra "Assistant off" (ninguna
  fuente lleva "In use"), el resumen de la sección dice "Off" y el pie ofrece "Use <proveedor activo>".
  **No se olvida nada:** `active`, `byPreset` y `lastByoProvider` se quedan como estaban
  (`llm.withAssistantDisabled`, que al encender **borra** el campo). En `ai:llm-set-config`, `disabled`
  lo pone o lo quita, y **cualquier `active`** ("Use …" en cualquier fila, también la del preset ya
  activo: con el asistente apagado `activateFooter` se pinta también para él) lo **quita**. Los cambios
  automáticos de proveedor de las transiciones de cuenta (`withActiveProvider` en `main.ts`: iniciar
  sesión/suscribirse activa NoteFlow AI, perder el plan vuelve al BYO) **no** lo tocan: el asistente sigue
  apagado. `toPublic` lo expone como `disabled: true` (`toPublicFor` de un preset no activo lo quita),
  **independiente de `configured`** — así los "Use …" siguen sabiendo si cada fuente puede responder.
  Al cambiar, main (`onAssistantToggled`) emite `ai:llm-presets-changed` a todas las ventanas (recargan la
  config) y, al apagar, **cierra la ventana del chat despegado** por el camino normal de cierre (la
  conversación vuelve a la principal). **Defensa en profundidad:** `ai:chat` responde con
  `ai:chat-error` `chatErrors.assistantOff` (`electron/i18n.ts`), `ai:profile-generate` con `{ok:false}`
  y el mismo texto, y `ai:chat-window-open` con `{ok:false}`. "Test", "Load list" y la edición de
  campos siguen funcionando (son ajustes). **Renderer:** `aiChatStore.assistantOff` (=
  `llmConfig.disabled`; antes de cargar la config, el último valor conocido en
  `localStorage['noteflow.assistantOff']`, para que el botón del editor no aparezca y desaparezca al
  arrancar); toda escritura de `llmConfig` pasa por `applyConfig`, que al apagar pliega el sidebar del
  chat, cancela una respuesta en curso y vacía `activeSources` (el cerebro deja de iluminar las notas
  citadas por la última respuesta). Con `assistantOff` se ocultan: el `AiChatButton` del editor
  (`NoteEditor`) y el `AiChatSidebar` (`App`), las pestañas **Chat** y **Profile** del `AiPanel` del
  cerebro (quedan **Related** y ⚙; la pestaña elegida se conserva y se muestra Related en su lugar,
  sin auto-enrutar a ⚙ por no estar configurado), los comandos de paleta `ai-chat`, `ai-ask` y
  `ai-profile`, y la fila **Profile** de Ajustes → IA; `openAiPanel('chat'|'profile')` enruta a
  `related`. **No** dependen de este ajuste: la IA local (Related, aristas del cerebro), el
  **autocompletado** (va por el plan NoteFlow AI con su propio interruptor, no por `settings.aiLlm`),
  las tareas con agentes y `ai-chats.json`. Tests: `tests/electron/llmPresetEdit.test.ts`
  (`withAssistantDisabled`) y `tests/lib/llmSources.test.ts` (`initialSource` → `'off'`).
- **RAG (`ai:chat` en main):** embebe la pregunta vía `aiIndex.search` (híbrido) → expande vecinos
  con `aiIndex.graph` → lee secciones de disco (`noteFormat.parseNoteDir`) → monta system prompt con
  contexto → stream. Emite `ai:chat-sources` (notas usadas) antes de los deltas. **Privacidad:** solo
  salen pregunta + chunks recuperados; las cifradas ya están fuera del índice.
- **Chat agéntico (tool-calling):** el chat **NO usa el CLI** — actúa con **function calling nativo**
  ejecutado en el main. Piezas: `electron/ai/llm/types.ts` (`ToolSchema`/`ToolCall`/`ToolResult`/
  `AgentMessage` + método `LlmProvider.streamTurn` que streamea texto y devuelve `toolCalls`),
  `anthropic.ts` (mapea a content blocks `tool_use`/`tool_result`; el `tool_use` llega completo tras
  el stream) y `openaiCompatible.ts` (añade `tools`+`tool_choice:auto` al payload y **acumula
  `delta.tool_calls` por índice** en el SSE). El **catálogo + ejecutor** vive en
  `electron/ai/llm/tools.ts` (`TOOLS`, `DESTRUCTIVE_TOOLS`, `executeTool(name,input,ctx)`),
  **desacoplado de main por DI** (`ToolContext`): lee/parsea con `noteFormat` y escribe reusando los
  primitivos factorizados del main `applyNoteWrite` / `applyNoteDelete` / `applyGroupsSet` /
  `applyFoldersSet` (heredan broadcast `notes-updated` + `schedulePush` + `scheduleIndex`; **sin
  senderId** → la propia ventana del chat también refresca). Las ediciones de una nota **existente**
  (`writeNoteRecord`) avisan además a `ctx.onNoteEdited(noteId)`, con el que main las apunta en el
  log de actividad por dispositivo (`userData/activity-log.json`, ver `architecture.md`). Estas
  escrituras sí bumpean el `updated` de la nota (`serializeNoteFolder` sin `preserveUpdated`), pero
  la sección Activity de Ajustes → General (`lib/activitySummary.ts`) solo ve por `updated` el
  **último** día de edición de cada nota; los días anteriores salen del log. Tools v1: `list_notes`, `get_note`,
  `list_groups`, `search_notes`, `create_note`, `update_note`, `add_section`, `update_section`,
  `rename_section`, `create_group`, `create_folder`, `rename_group`, `rename_folder`, `delete_*`.
  Las **notas cifradas** se listan pero no se leen/editan. Las **notas vinculadas** (archivo externo, id
  `lnk:`; las de texto plano salen marcadas "plain-text file, NOT Markdown" en `list_notes`/`get_note` y sin
  etiquetas) entran por `ctx.linked` (`LinkedToolApi`, cableado en `main.ts` a `linkedNotes.ts`): se listan,
  leen y buscan como las demás; `update_section` escribe en el archivo (con la misma comprobación de huella:
  si cambió fuera, la tool falla sin escribir); `update_note` toca solo metadatos locales; `add_section` /
  `rename_section` / `delete_section` fallan (una sola sección); `delete_note` solo **desvincula** (el archivo
  nunca se borra; el confirm lo dice). Sin "deshacer" del chat para ellas (no hay snapshot de carpeta). El
  contexto del chat (`readAnyNote` en `main.ts`) también las lee. El **bucle** en `ai:chat` itera
  `streamTurn`→ejecutar tools→realimentar `role:'tool'` hasta que no haya `toolCalls` (máx. 12 pasos,
  `MAX_AGENT_STEPS`). **`reasoning_details`:** con razonamiento + tools, OpenRouter recomienda (y
  DeepSeek / Anthropic con thinking **exigen**) reenviar el razonamiento del turno del asistente que
  pidió las tools. `openaiCompatible.streamTurn` acumula `delta.reasoning_details` del SSE
  (`accumulateReasoningDetails`: por `index`, concatenando `text`/`summary`/`data`, el resto de campos
  —`signature`, `id`, `format`…— último valor) y lo devuelve en `AgentTurnResult.reasoningDetails`
  **solo si llegó alguno**; el bucle lo cuelga del mensaje `assistant` con `toolCalls` que realimenta
  en ese mismo turno, y `toOpenAiMessages` lo serializa como `reasoning_details` **solo** ahí (una API
  OpenAI-compatible estricta no debe ver el campo nunca). No se guarda en el historial: los turnos
  previos del usuario van sin él. Aplica a **cualquier** proveedor OpenAI-compatible que lo mande: el
  plan gestionado (el proxy inyecta el `reasoning_effort` del catálogo) y también un BYO como
  OpenRouter con un modelo de razonamiento, que streamea `reasoning_details` por su cuenta y recibe
  el mismo passthrough; Anthropic (SDK propio) no usa este campo. Test:
  `tests/electron/openaiReasoningDetails.test.ts`. **Tools siempre activas** (el modelo decide); **solo las destructivas piden
  confirmación**: el main emite `ai:chat-confirm-request` y `await`ea `chatConfirms` (resuelto por
  `ai:chat-confirm`); si se cancela, devuelve un `ToolResult` "user declined" sin abortar el turno.
- **Errores a mitad de respuesta (nunca se pierden):** como cada paso del bucle agéntico es una
  petición propia, un fallo (típico: agotar la cuota mensual del plan gestionado, 429 con
  `monthly_quota_exceeded`) suele llegar **después** de que el modelo ya haya escrito texto. Ojo al
  camino de cada tipo de fallo: el **429 de cuota** lo rechaza el proxy ANTES de reenviar, así que
  llega como **error HTTP al arrancar el paso** (rama `!res.ok`); los **frames SSE de error** cubren
  los fallos de OpenRouter a media stream. Dos piezas lo garantizan: (1)
  `openaiCompatible.streamTurn` **no se traga los frames SSE de error** (`data: {"error":…}`) — el
  `JSON.parse` sigue ignorando keepalives/frames partidos, pero un payload con `error` **lanza**
  (con el **código máquina delante**, porque `friendlyChatError` hace `raw.includes(...)`) y cancela
  el reader; el provider de Anthropic ya propaga por SDK. (2) En el renderer, `ChatTurn` tiene
  **`error`** (el turno entero *es* el error → burbuja roja) y **`errorText`** (falló tras emitir
  texto → se conserva la respuesta parcial como Markdown y el error se pinta en una fila roja debajo,
  `ChatView`). Antes el listener `onAiChatError` hacía `last.content || ⚠…` y descartaba el error si
  ya había texto: la respuesta se cortaba a medias sin ninguna señal.
- **Indicador de progreso del chat (invariante "si no hay indicador, ha terminado"):** mientras
  `streaming` es true **siempre** hay un cue al pie de la conversación hasta done/error/cancel.
  Componente `ChatActivityIndicator` en `ChatView` (se suscribe él mismo con selectores primitivos y
  tiene su propio timer → el chequeo de inactividad no re-renderiza la lista de mensajes); la regla es
  pura en `src/lib/chatActivity.ts` (`chatActivityCue`, test en `tests/lib/chatActivity.test.ts`):
  tool en curso o tarjeta de confirmación → nada (esa fila/tarjeta ya es el feedback);
  `awaitingModelText` (inicio o tras un tool result) o **sin delta desde hace `STREAM_IDLE_MS`
  (1,3 s)** → fila **"Thinking…"**; texto fluyendo → tres puntos pulsando (accent, texto sr-only).
  El fallback por inactividad cubre el hueco típico del bucle agéntico: preámbulo ("Voy a buscar…")
  y luego segundos generando los argumentos del tool call antes de que llegue `ai:chat-tool-call`.
  El store guarda `lastDeltaAt` (ms del último delta del turno; `null` al enviar). Ambas variantes
  comparten caja (`h-6`) para no mover el layout al alternar.
- **Iluminación de fuentes:** las notas citadas se "encienden" en el cerebro — pulso/halo aditivo
  brillante en 3D (`litGroup` en `BrainScene`, parpadeo por `sin`) y halo + anillo en 2D
  (`BrainCanvas`; esos nodos no se apagan con el hover). NO se fuerzan etiquetas (eso metía ruido). Prop `highlightedNoteIds`.
- **Historial de chats:** sesiones en `userData/ai-chats.json` (local), gestionadas por `aiChatStore`
  (crear/abrir/borrar; se persiste al terminar cada respuesta). Selector de modelo en el chat
  (cambia el modelo del preset activo; con NoteFlow AI, si el elegido tiene `costIndex >= 2`, un badge
  rojo "xN" a su izquierda con tooltip — `ChatView`, mismo umbral que el chip "≈N× quota" de `quotaChipTone`). Textos del panel vía i18n (`src/i18n/{en,es}/aiPanel.ts`).
  Los **listeners del stream** (`aiChatStore.initListeners`) los monta **`App` una vez por ventana**
  (no `AiPanel`): la misma conversación corre en el cerebro y en el sidebar del editor, y una
  respuesta sigue llegando aunque se cambie de vista. `AiPanel` solo recarga config + sesiones.
- **Enrutado del panel desde la paleta de comandos:** `aiChatStore` expone `panelTab`/`pendingPrompt`
  + `openAiPanel(tab, prompt?)` (tipo `PanelTab = 'chat'|'related'|'profile'|'settings'`). La
  `CommandPalette` abre la brain view (`setBrainView(true)`) y llama `openAiPanel` para que el
  `AiPanel` cambie de pestaña reactivamente (un `useEffect` consume `panelTab` y gana sobre el
  auto-routing de primera vez). **Auto-routing de primera vez (`AiPanel`):** solo enruta a
  `settings` cuando **no hay proveedor configurado** (onboarding); con proveedor el panel aterriza
  **siempre en `chat`**. La pestaña `profile` **nunca se abre sola** — se llega pulsándola, desde la
  paleta o desde Settings → AI ("Redo questionnaire"). El comando inline **"Ask AI"** pasa un `prompt`: `openAiPanel`
  arranca un chat nuevo y deja `pendingPrompt`, que `ChatView` auto-envía en cuanto hay proveedor
  configurado (si no, queda en cola). Sin IPC nuevo — es routing in-renderer vía store.
- **Segundo cerebro (cuestionario de baja fricción):** el `ProfileFlow` vive en la pestaña
  **Profile** del panel de IA y **solo se abre a petición del usuario** (pestaña, paleta de comandos
  o Settings → AI); no hay auto-apertura al entrar al cerebro. La UI es **data-driven** desde
  `profileQuestions.ts` (`PROFILE_SECTIONS` → secciones **Professional / Personal / Your style /
  Working with the AI**; campos tipo `chips`/`tags`/`text`/**`choice`** — `PROFILE_FIELDS` los aplana).
  **Diseño indirecto > directo:** la mayor señal viene de **preguntas-proxy de baja fricción**
  (música/cine/libros favoritos, viaje soñado) y **binarias "esto o lo otro"** (`choice`,
  single-select) pensadas para tap-ear el **Big Five (OCEAN)** — el modelo las interpreta como
  **priors suaves** (correlaciones modestas, nunca veredictos). Se conservan algunos chips directos
  de auto-descripción (enfoque **híbrido**). El usuario también puede **adjuntar archivos** y
  **enlaces**. Al generar, `ai:profile-generate` recibe `{fields (con `section`), fileIds, urls,
  locale}` (agrupa las respuestas por sección en el prompt) y el LLM **infiere/abstrae/organiza** en
  una nota de perfil (creada por `notesStore`). El `locale` (en qué idioma escribe el LLM el perfil) lo
fija `detectLocale()` según el **ajuste de idioma de la app** (`languageStore`, no `navigator.language`),
de modo que el perfil sigue el idioma de la UI (NO cambia el idioma del **chat**, que sigue detectando
el idioma del texto del usuario). El **esquema del wizard** (labels/hints/opciones) es i18n vía la
factory `getProfileQuestions(t)` (namespace `aiPanel.profileForm`); marcas en opciones (Notion, Figma,
Python…) quedan literales. **Borrador persistente:** las
  respuestas del wizard viven en `aiChatStore.profileDraft` (no en `useState`) para sobrevivir al
  desmontaje de `ProfileFlow` al cambiar de pestaña (p. ej. ir a Settings a arreglar el proveedor tras un
  fallo y volver). Es **de sesión** (los bytes de los adjuntos viven en la caché del main, también de
  sesión); se limpia (`resetProfileDraft`) tras generar con éxito. **Tras generar:** la pestaña Profile
  muestra `ProfileSummary` (estado "Profile created" con enlace a la nota + "Start over") en vez del wizard
  vacío; `AiPanel` decide por `aiProfile.noteId`. **Regenerar** (Start over → Generate) **reusa la misma
  nota** (`existingNoteId`) en vez de crear un duplicado. **Privacidad/abstracción:**
  el cuerpo describe a la persona en **rasgos/valores abstractos** (lo que un favorito *representa*,
  no el título); los favoritos literales van en una sección final **"Soft signals (raw — do not
  cite)"** marcada como background-only. El `CHAT_SYSTEM_BASE` además prohíbe name-dropping de esas
  preferencias en chats no relacionados (recomendar directo, sin "como te gusta X…").
- **Adjuntos nativos (la app NUNCA procesa documentos):** la capa LLM admite `Attachment`
  (`{kind:'pdf'|'image', mediaType, data:base64}`) vía `ChatOptions.attachments`; `anthropic.ts`
  los mapea a bloques `document`/`image` y `openaiCompatible.ts` las imágenes a `image_url` parts.
  Qué se ofrece lo decide `providerCapabilities(preset, activeModel)` (en `llm/index.ts`, expuesto en
  `LlmConfigPublic.capabilities`): **PDF solo Anthropic**; las **imágenes son por preset** porque el
  soporte de visión es **dependiente del modelo** — cada preset declara un default `images?` en
  `presets.ts` (false en los de solo-texto: **DeepSeek/MiniMax/Moonshot**, que rechazan `image_url`
  con un 400; true en los vision-capaces/flexibles: OpenAI/OpenRouter/Ollama/Custom). **Excepción:
  los presets con `modelMeta`** (hoy solo `noteflow`, cuyo catálogo mezcla modelos con y sin visión)
  refinan el flag **por modelo activo** — manda `modelMeta[activeModel].images` sobre el default del
  preset; para `noteflow` es el `images` del **catálogo efectivo** (columna `images` de
  `ai_models`; ver "Catálogo de modelos de NoteFlow AI" arriba). En el catálogo actual (0013 = respaldo)
  **los cinco modelos aceptan imágenes**, incluido el por defecto (`suggestedModels[0]`,
  `deepseek/deepseek-v4.1-flash-1017`); con el anterior (0012) el por defecto era text-only. No dar por
  hecho que siempre será así: una fila con `images = false` vuelve a desactivar el adjunto de imágenes
  para ese modelo. `.txt/.md` se
  incrustan como texto (universal). DOCX/OCR no se soportan (requerirían procesar). El picker capa las
  extensiones y `ai:chat` filtra los adjuntos por `caps` (defensa en profundidad: si cambias a un
  proveedor sin imágenes, los adjuntos de imagen no se envían). **Archivos de texto/código:** se admite
  una lista amplia de extensiones de texto plano (`TEXT_EXTS` en `main.ts`: .txt/.md + código .py/.js/
  .ts/.go/.rs/… + config .json/.yaml/.toml/… + .sql/.html/.css/…) — todo lo que **ya es texto**, sin
  parsear; se incrustan verbatim (cap 20k chars/archivo). Formatos binarios/estructurados (docx, xlsx)
  no. **Error amable:** si mandas una imagen a un modelo de solo-texto, `friendlyChatError` detecta el
  fallo típico (HTTP 400 `unknown variant image_url`) y devuelve un mensaje claro en vez del JSON crudo.
  Los **enlaces** se descargan con `net.fetch` + `fetchReadableText`
  (https validado, timeout 8s, strip HTML→texto, cap 6000 chars) y van como contexto.
  - **En el chat** (no solo el perfil): el composer de `ChatView` tiene un botón 📎 (`pickAttachments`
    en `aiChatStore`) que abre `ai:chat-pick-files`; los adjuntos pendientes se muestran como chips
    removibles y se cuelgan del turno de usuario al enviar (`ChatTurn.attachments`, metadatos solo).
    `sendMessage` reenvía los `attachmentIds` de **cada** turno en el payload, así las preguntas de
    seguimiento conservan la imagen/PDF en contexto (los bytes viven en `chatFiles` toda la sesión de
    app; al reabrir un chat guardado en disco los bytes ya no están, solo se ven los chips). El picker
    escala las extensiones por `capabilities` (mismo helper `pickFilesIntoCache` que el perfil).
- **Dep nueva:** `@anthropic-ai/sdk` (JS puro, sin binario nativo → no toca `asarUnpack`/postinstall).
- **Smoke:** `scripts/ai-chat-smoke.cjs` (servidor mock OpenAI-compatible; corre con `node`, sin
  Electron): listar modelos, streaming, abort, **tool-calling** (acumulación de `tool_calls`
  fragmentados por índice + turno de seguimiento con `role:'tool'`) y **adjuntos** (imagen →
  `content` array con `image_url`). El mock usa `res.on('close')`
  para limpiar el `setInterval` (con `req.on('close')` Node moderno lo mataba al consumir el body).
- **Pendiente:** verificación manual en app real (necesita key/Ollama); monetización/nube (Fase 4,
  diseño en `.agents/context/monetization.md`).
