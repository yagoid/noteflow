# LLM, chat agéntico y segundo cerebro

- [Interruptores y dónde corre el LLM](#interruptores-y-dónde-corre-el-llm)
- [Proveedores](#proveedores)
- [Catálogo de modelos de NoteFlow AI](#catálogo-de-modelos-de-noteflow-ai)
- [Ajustes del asistente (`LlmConfigView`)](#ajustes-del-asistente-llmconfigview)
- [Asistente desactivado](#asistente-desactivado)
- [RAG y privacidad](#rag-y-privacidad)
- [Chat agéntico (tool-calling)](#chat-agéntico-tool-calling)
- [Errores y progreso del chat](#errores-y-progreso-del-chat)
- [Panel, historial e iluminación de fuentes](#panel-historial-e-iluminación-de-fuentes)
- [Segundo cerebro (perfil)](#segundo-cerebro-perfil)
- [Adjuntos](#adjuntos)
- [Pruebas](#pruebas)

## Interruptores y dónde corre el LLM

Código en `electron/ai/llm/` (main) y `src/components/AiPanel/` (renderer).

- Dos interruptores independientes: `settings.ai.enabled` (embeddings: RAG y aristas de contenido) y
  `settings.aiLlm` con un proveedor configurado (chat y generación). El chat funciona sin el primero,
  pero sin contexto de las notas. `settings.aiLlm.disabled` apaga el segundo sin tocar el primero
  (§ "Asistente desactivado").
- El LLM corre en el **proceso main**, no en el `aiWorker` (que solo hace embeddings y SQLite).
- La API key se cifra por proveedor con `safeStorage` y **nunca llega al renderer** (solo `hasKey`).

## Proveedores

### Presets y modelo efectivo

- Presets en `electron/ai/llm/presets.ts`; dos transportes de API: `anthropic` (SDK oficial,
  `messages.stream`) y `openai` (fetch SSE a `/chat/completions`). NoteFlow AI (gestionado) va primero.
- Cada preset guarda su propia key, modelo y `baseUrl` (`aiLlm.byPreset`): cambiar de proveedor no
  mezcla credenciales. `baseUrl` no es editable en Anthropic ni en NoteFlow AI.
- El preset `noteflow` no usa API key: su credencial es un access token fresco de la cuenta por
  petición (`resolveConfigAsync`; ver `.agents/context/monetization/managed-ai.md` § "Credencial").
- Trampa: `presetOf()` con un id desconocido cae en `anthropic`, no en `PRESETS[0]`.
- **Modelo efectivo** (`effectiveModel`, `electron/ai/llm/index.ts`): el guardado o, si no hay,
  `suggestedModels[0]`. En los presets de catálogo curado (los que llevan `modelMeta`, hoy solo
  `noteflow`, cuyo proxy rechaza lo que no esté en el catálogo) un modelo guardado que ya no está en
  el catálogo también cae al primero. Ese respaldo es **solo en memoria**: `settings.aiLlm` conserva
  el id, y si un catálogo posterior lo vuelve a traer, vuelve a ser el efectivo. En los presets de
  clave propia el modelo es libre y se respeta tal cual.

### Suscripciones externas (ChatGPT, Claude, Copilot)

Ajustes → IA → Tu suscripción. Los presets `chatgpt`, `claude-plan` y `copilot` implementan la misma
interfaz `LlmProvider`. Conectar (`ai:llm-link-subscription`) y seleccionar el proveedor son acciones
independientes. Las credenciales quedan en main, fuera del dir de notas; la interfaz solo recibe el
estado de conexión y los modelos.

- **ChatGPT:** OAuth en el navegador (PKCE, nonce, callback de loopback), tokens cifrados con el
  llavero, renovación y revocación; Responses API con streaming.
- **Cancelar la conexión:** mientras ChatGPT espera el callback (hasta 5 min) o Copilot sondea el
  código de dispositivo (hasta 15 min), el botón queda ocupado y la cuenta bloqueada. «Cancelar» llama
  a `ai:llm-cancel-subscription-link`. Solo si de verdad abortó un inicio de sesión, la llamada de
  conectar responde `cancelled: true` y la interfaz calla su error. Pasado ese punto (ChatGPT ya guardó
  la cuenta y lista modelos) responde `false` y la conexión termina con su resultado real, error
  incluido. Si OpenAI ya había emitido los tokens de una cuenta nueva, se revocan; en una
  reautorización de una cuenta guardada no se revocan, porque no está confirmado que revocar el token
  nuevo deje vivo el secreto guardado del mismo `client_id`.
- **Claude:** usa el binario oficial de Claude Code que instaló el usuario, con su sesión de
  claude.ai. Cada turno arranca en un directorio temporal con las herramientas nativas, las
  personalizaciones y MCP **desactivados**, y recibe el contexto por stdin. Las acciones sobre notas
  vuelven como una solicitud delimitada por un identificador aleatorio por turno al despachador de
  NoteFlow, que aplica sus confirmaciones.
- **Copilot:** autorización por dispositivo en GitHub; las operaciones sobre notas pasan por NoteFlow.
- El autocompletado no usa estos proveedores: va siempre por el proxy de NoteFlow AI.

## Catálogo de modelos de NoteFlow AI

`electron/ai/llm/managedCatalog.ts` (tests: `tests/electron/managedCatalog.test.ts`). La fuente de
verdad es la tabla Supabase `public.ai_models`, que el proxy sirve en `GET <ai-proxy>/models` con
metadatos por entrada (`cost_index`, `images`, `recommended`; nunca precios). Así un modelo nuevo
aparece en el selector sin release.

- **Cuándo se descarga:** en segundo plano en cada cambio de estado de la cuenta con plan usable
  (cubre arranque, inicio de sesión y llegada de entitlements) y en cada lectura de `ai:llm-presets`,
  con throttle de 10 min tras un éxito y single-flight. Forzado al recibir el chat un 400
  `model_not_allowed` (el modelo se retiró en el servidor: así solo falla ese mensaje). Un 401
  invalida el access token.
- **Validación todo o nada** (`sanitizeManagedCatalog`): una entrada mal formada, una lista vacía o de
  más de 200, o un proxy muy antiguo que solo manda ids → se ignora la respuesta entera. Un proxy
  anterior a la migración 0013 (manda `quota_multiplier` en vez de `cost_index`) sí se adopta, con el
  multiplicador como pista de coste, para usar los modelos que ese proxy permite.
- **Caché** en `settings.aiManagedCatalog` (local, `userData`); si cambió se emite
  `ai:llm-presets-changed`. Una caché con la forma antigua se ignora sin romper
  (`parseStoredManagedCatalog` → null) y rige el respaldo hasta el primer refresco. Catálogo efectivo:
  el cacheado o, si no hay, las constantes `NOTEFLOW_AI_MODELS` + `NOTEFLOW_AI_MODEL_META` de
  `presets.ts`. Main lo siembra al arrancar (`loadManagedCatalogCache`, antes de `initAccount`).
- `effectiveModel`, `acceptsModel`, las capacidades y `ai:llm-presets` usan **el mismo** catálogo
  (`livePreset` = `withManagedCatalog(presetOf(id))`).
- Invariantes: refrescar **nunca** toca el modelo guardado, y un fallo de red o una respuesta inválida
  **nunca** vacía ni pisa la caché buena.
- El `replaced_by` de `ai_models` no llega al cliente: lo aplica el proxy, reescribiendo al sucesor
  las peticiones a un id retirado (para builds antiguos con el catálogo fijo en código).

## Ajustes del asistente (`LlmConfigView`)

Embebido en Ajustes → IA y en la pestaña de ajustes del panel del cerebro. Una lista con cinco filas
de radio: NoteFlow AI, Your API key, Your subscription, Local model (presets sin clave: Ollama,
Custom) y Off. NoteFlow AI no aparece en ningún `<select>`; sin el plan, su fila ofrece el detalle
del plan (`PlanDetail product="ai"`, que `initialOffer` abre directamente desde Ajustes → Cuenta).
Los nombres de proveedor salen del `label` de main, salvo los que son palabras y no marcas, que se
traducen por id en `aiPanel.provider.presetNames`. Helpers puros en `src/lib/llmSources.ts`
(tests: `tests/lib/llmSources.test.ts`; los de main en `tests/electron/llmPresetEdit.test.ts`).

### Fila elegida frente a fuente en uso

- La fila elegida (`view`, tipo `AssistantRow`) es **estado de vista**, no el proveedor activo: se
  resuelve una vez (`initialSource`) al tener la config y no se mueve sola. Motivo: que main active
  NoteFlow AI tras suscribirse no debe sacar al usuario de la fila en la que está (igual que `view`
  en `SyncPanel`).
- La fuente en uso (`llmConfig.active`, solo si `configured`) lleva la pastilla «In use» si está
  verificada o «Not tested» si no.
- **Solo «Use <proveedor>»** (`setLlmConfig({ active })`) cambia de proveedor; cambiar el `<select>`
  de proveedor no lo activa. Con el preset elegido sin configurar, el botón sale deshabilitado y el
  pie dice qué falta; con NoteFlow AI sin plan no se ofrece.

### Editar un preset sin activarlo

Los campos se ven siempre, también antes de activar la fuente. Cada edición va al preset mostrado con
el parámetro `preset` de `ai:llm-set-config`: main edita `byPreset[preset]` (`llm.withPresetFields`,
con los guards `acceptsModel`/`acceptsBaseUrl` de ese id) y **nunca** cambia `active`,
`lastByoProvider` ni la restauración pendiente. Las vistas de presets no activos se leen con
`ai:llm-get-config(preset)` (`llm.toPublicFor`); «Load list», «Detect» y «Test» también reciben el
`preset` y resuelven la config en una copia en memoria (`llm.asActivePreset`).

### Verificado

`src/lib/llmVerified.ts` (localStorage `noteflow.llmVerified`, compartido por las ventanas) guarda por
preset la huella `modelo + URL` con la que pasó un «Test» o llegó una respuesta del chat sin error.
Un Test fallido o guardar/quitar la clave lo borra; cambiar modelo o URL lo invalida por huella.
`noteflow` cuenta como verificado si está `configured`. Es solo una pista de la etiqueta: no bloquea
el chat, y la app **no hace llamadas propias con la clave** para comprobarla.

### Selector de modelo

En un preset de catálogo curado (`preset.modelMeta`) las opciones son exactamente el catálogo, sin
texto libre ni botón de carga (main lo refresca solo); en el resto, sugeridos + listados + el
guardado, con texto libre. Main aplica la misma regla como defensa en profundidad:
`ai:llm-set-config` descarta un `model` que `llm.acceptsModel()` rechace. El chip de coste usa
`quotaChipTone` (desde ≈2× de cuota).

Debajo, en Ajustes → IA, la sección «Your notes and AI» (`src/components/Settings/AiPanel.tsx`) reúne
la IA local, el perfil, el autocompletado (`.agents/context/ai/autocomplete.md`) y la skill del CLI.

## Asistente desactivado

`settings.aiLlm.disabled`, local por dispositivo; fila «Off» de la lista de fuentes.

- **No se olvida nada:** `active`, `byPreset` y `lastByoProvider` se quedan como estaban
  (`llm.withAssistantDisabled`, que al encender borra el campo).
- En `ai:llm-set-config`, `disabled` lo pone o lo quita, y **cualquier** `active` lo quita (también
  el del preset ya activo). Los cambios automáticos de proveedor por transiciones de cuenta
  (`withActiveProvider` en `electron/main.ts`) **no** lo tocan: el asistente sigue apagado.
- `toPublic` expone `disabled` **independiente de `configured`**, para que los «Use …» sigan sabiendo
  si cada fuente puede responder.
- Al cambiar, main (`onAssistantToggled`) emite `ai:llm-presets-changed` a todas las ventanas y, al
  apagar, cierra la ventana del chat despegado por el camino normal (la conversación vuelve a la
  principal).
- **Defensa en profundidad en main:** `ai:chat` responde `ai:chat-error` con
  `chatErrors.assistantOff` (`electron/i18n.ts`), y `ai:profile-generate` y `ai:chat-window-open`
  devuelven `{ok:false}`. «Test», «Load list» y editar campos siguen funcionando.
- **Renderer:** `aiChatStore.assistantOff`; antes de cargar la config usa el último valor de
  `localStorage['noteflow.assistantOff']` para que el botón del editor no parpadee al arrancar. Toda
  escritura de `llmConfig` pasa por `applyConfig`, que al apagar pliega el sidebar del chat, cancela la
  respuesta en curso y vacía `activeSources`. Se ocultan el botón y el sidebar del chat del editor, las
  pestañas Chat y Profile del panel del cerebro (`openAiPanel('chat'|'profile')` enruta a `related`),
  los comandos de paleta `ai-chat`, `ai-ask` y `ai-profile` y la fila Profile de Ajustes.
- **No dependen** de este ajuste: la IA local, el autocompletado (va por el plan NoteFlow AI con su
  propio interruptor), las tareas con agentes y `ai-chats.json`.

## RAG y privacidad

`ai:chat` en main, sin contexto explícito (el cerebro): embebe la pregunta con `aiIndex.search`
(híbrido), expande vecinos con `aiIndex.graph`, lee las secciones de disco
(`noteFormat.parseNoteDir`), monta el system prompt y streamea. Emite `ai:chat-sources` antes de los
deltas. **Al LLM solo salen la pregunta y los fragmentos recuperados**; las notas cifradas y las
secciones `aiHidden` ya están fuera. El contexto explícito del chat del editor:
`.agents/context/ai/editor-chat.md` § "Backend del contexto".

## Chat agéntico (tool-calling)

El chat **no usa el CLI**: actúa con function calling nativo ejecutado en main. `LlmProvider.streamTurn`
(`electron/ai/llm/types.ts`) streamea texto y devuelve `toolCalls`; `anthropic.ts` mapea a bloques
`tool_use`/`tool_result` y `openaiCompatible.ts` acumula `delta.tool_calls` por índice en el SSE.

### Contrato de las tools

- Catálogo y ejecutor en `electron/ai/llm/tools.ts` (`TOOLS`, `DESTRUCTIVE_TOOLS`, `executeTool`),
  desacoplado de main por inyección (`ToolContext`). Las tools siempre están activas; el modelo
  decide.
- Escriben con los mismos primitivos que la app (`applyNoteWrite`, `applyNoteDelete`,
  `applyGroupsSet`, `applyFoldersSet`), así heredan broadcast `notes-updated`, `schedulePush` y
  `scheduleIndex`. Van **sin senderId**, para que la propia ventana del chat también refresque.
- **Solo las destructivas** (`delete_note`, `delete_section`, `delete_group`, `delete_folder`) piden
  confirmación: main emite `ai:chat-confirm-request` y espera `ai:chat-confirm`; si se cancela,
  devuelve un `ToolResult` «user declined» sin abortar el turno.
- Lo que ve el usuario de cada tool (etiqueta en curso, `summary` de la fila, destino de la
  confirmación) sale de `electron/i18n.ts` → `chatTools` en el idioma de la app (`ctx.lang`); el
  `content` que vuelve al modelo sigue en inglés, porque es para él (incluidos los errores que le
  dicen cómo corregirse). El `summary` se guarda en el historial tal cual: no cambia si después se
  cambia de idioma.
- Las notas cifradas se listan pero no se leen ni se editan; las secciones `aiHidden` no se exponen.
- Las ediciones de una nota existente avisan a `ctx.onNoteEdited`, que las apunta en el log de
  actividad por dispositivo (`userData/activity-log.json`). Bumpean el `updated` de la nota, pero la
  sección Activity de Ajustes solo ve por `updated` el último día de edición; los anteriores salen del
  log.
- **Notas vinculadas** (id `lnk:`, por `ctx.linked` → `linkedNotes.ts`): se listan, leen y buscan
  como las demás (las de texto plano marcadas «plain-text file, NOT Markdown»). `update_section`
  escribe en el archivo con la misma comprobación de huella (si cambió fuera, falla sin escribir);
  `update_note` toca solo metadatos locales; `add_section`, `rename_section` y `delete_section` fallan
  (una sola sección); `delete_note` solo **desvincula**, el archivo nunca se borra. No tienen
  «deshacer» del chat.

### Bucle y `reasoning_details`

- `ai:chat` itera `streamTurn` → ejecutar tools → realimentar `role:'tool'` hasta que no haya
  `toolCalls`, como mucho `MAX_AGENT_STEPS` (12) pasos.
- Con razonamiento + tools, OpenRouter recomienda (y DeepSeek y Anthropic con thinking exigen)
  reenviar el razonamiento del turno que pidió las tools. `openaiCompatible.streamTurn` acumula
  `delta.reasoning_details` (`accumulateReasoningDetails`) y lo devuelve solo si llegó alguno; el
  bucle lo cuelga del mensaje `assistant` con `toolCalls` de ese mismo turno y `toOpenAiMessages` lo
  serializa **solo** ahí: una API OpenAI-compatible estricta no debe ver el campo nunca. No se guarda
  en el historial. Vale para cualquier proveedor OpenAI-compatible que lo mande (el plan gestionado y
  un BYO como OpenRouter). Test: `tests/electron/openaiReasoningDetails.test.ts`.

## Errores y progreso del chat

### Errores a mitad de respuesta

Cada paso del bucle agéntico es una petición propia, así que un fallo suele llegar **después** de que
el modelo ya escribiera texto. Invariante: ese texto no se pierde.

- El 429 de cuota del plan gestionado lo rechaza el proxy antes de reenviar: llega como error HTTP al
  arrancar el paso. Los frames SSE de error cubren fallos de OpenRouter a media stream.
- `openaiCompatible.streamTurn` no se traga los frames `data: {"error":…}`: lanza con el código
  máquina delante (`friendlyChatError` hace `raw.includes(...)`) y cancela el reader; keepalives y
  frames partidos se siguen ignorando.
- En el renderer, `ChatTurn.error` es un turno que es entero un error; `ChatTurn.errorText` es un fallo
  tras emitir texto: se conserva la respuesta parcial y el error va en una fila debajo.

### Indicador de progreso

Invariante: «si no hay indicador, ha terminado». Mientras `streaming` es true siempre hay un cue al
pie hasta done, error o cancel. Regla pura en `src/lib/chatActivity.ts` (`chatActivityCue`, test en
`tests/lib/chatActivity.test.ts`): tool en curso o tarjeta de confirmación → nada (ya son el
feedback); esperando texto del modelo o sin delta desde hace `STREAM_IDLE_MS` → «Thinking…»; texto
fluyendo → tres puntos. El respaldo por inactividad cubre el hueco del bucle agéntico entre el
preámbulo y la llegada de `ai:chat-tool-call`. `ChatActivityIndicator` se suscribe por su cuenta para
que su temporizador no re-renderice la lista de mensajes.

## Panel, historial e iluminación de fuentes

- Los listeners del stream (`aiChatStore.initListeners`) los monta **`App` una vez por ventana**, no
  `AiPanel`: la misma conversación corre en el cerebro y en el sidebar del editor, y una respuesta
  sigue llegando aunque se cambie de vista.
- Sesiones en `userData/ai-chats.json` (local), gestionadas por `aiChatStore`; se persiste al terminar
  cada respuesta. El selector de modelo del chat cambia el modelo del preset activo.
- Enrutado desde la paleta: `aiChatStore.openAiPanel(tab, prompt?)` sin IPC. Con proveedor el panel
  aterriza siempre en `chat`; solo enruta a `settings` sin proveedor configurado. La pestaña
  `profile` **nunca se abre sola**. «Ask AI» deja un `pendingPrompt` que `ChatView` envía al haber
  proveedor.
- Las notas citadas se encienden en el cerebro (prop `highlightedNoteIds`): halo en 3D y en 2D, que
  no se apaga con el hover. No se fuerzan sus etiquetas: metía ruido.

## Segundo cerebro (perfil)

Cuestionario en la pestaña Profile del panel de IA, **solo a petición** del usuario (pestaña, paleta
o Ajustes → IA). Esquema data-driven en `profileQuestions.ts` (i18n vía `getProfileQuestions(t)`).

- **Diseño indirecto:** la mayor señal viene de preguntas proxy de baja fricción (música, cine,
  libros, viaje soñado) y de binarias «esto o lo otro» pensadas para el Big Five; el modelo las toma
  como priors suaves, nunca como veredictos. Se conservan algunos chips directos de autodescripción.
- `ai:profile-generate` recibe `{fields, fileIds, urls, locale}` y el LLM infiere y organiza una nota
  de perfil. El `locale` sale del **ajuste de idioma de la app** (`languageStore`), no de
  `navigator.language`; no cambia el idioma del chat, que sigue al texto del usuario.
- El borrador vive en `aiChatStore.profileDraft` para sobrevivir al desmontaje al cambiar de pestaña;
  es de sesión (los adjuntos también) y se limpia tras generar. Regenerar **reusa la misma nota**
  (`existingNoteId`).
- **Privacidad:** el cuerpo describe rasgos y valores abstractos; los favoritos literales van en una
  sección final «Soft signals (raw — do not cite)». `CHAT_SYSTEM_BASE` prohíbe citar esas
  preferencias en chats no relacionados.

## Adjuntos

La app **nunca procesa documentos**: los manda nativos al proveedor (`Attachment` en
`ChatOptions.attachments`) o, si ya son texto, los incrusta tal cual.

- Qué se ofrece lo decide `providerCapabilities(preset, activeModel)` (`electron/ai/llm/index.ts`):
  PDF solo con Anthropic; imágenes por preset (`images` en `presets.ts`: false en los de solo texto,
  que rechazan `image_url` con un 400). En los presets con `modelMeta` (`noteflow`) manda el `images`
  del modelo activo en el catálogo efectivo: no dar por hecho que todos los modelos aceptan imágenes.
- `ai:chat` filtra los adjuntos por capacidades (defensa en profundidad al cambiar a un proveedor sin
  imágenes). `friendlyChatError` traduce el 400 `unknown variant image_url` a un mensaje claro.
- Texto y código (`TEXT_EXTS` en `electron/main.ts`) se incrustan verbatim, máx. 20k caracteres por
  archivo. DOCX, XLSX y OCR no se soportan (requerirían procesar).
- Enlaces: `net.fetch` + `fetchReadableText` (solo https, timeout 8 s, HTML a texto, máx. 6000
  caracteres).
- En el chat, `sendMessage` reenvía los `attachmentIds` de **cada** turno, así las preguntas de
  seguimiento conservan la imagen o el PDF. Los bytes viven en la caché de main durante la sesión de
  la app; un chat guardado reabierto solo conserva los chips.

## Pruebas

`scripts/ai-chat-smoke.cjs` (servidor mock OpenAI-compatible, corre con `node`): modelos, streaming,
abort, tool-calling con `tool_calls` fragmentados y adjuntos. Trampa del mock: limpia su
`setInterval` en `res.on('close')`; con `req.on('close')` Node moderno lo mataba al consumir el body.
