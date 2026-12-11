# NoteFlow AI: IA gestionada

- [Principio: un preset más](#principio-un-preset-más)
- [Proxy ai-proxy](#proxy-ai-proxy)
- [Catálogo de modelos en BD](#catálogo-de-modelos-en-bd)
- [Upstream OpenRouter](#upstream-openrouter)
- [Cuota por coste real](#cuota-por-coste-real)
- [Coste acotado: reserva, concurrencia y topes](#coste-acotado-reserva-concurrencia-y-topes)
- [Endpoint GET /usage](#endpoint-get-usage)
- [Autocompletado en el editor](#autocompletado-en-el-editor)
- [Cliente: preset noteflow](#cliente-preset-noteflow)
- [Selector de fuente del asistente](#selector-de-fuente-del-asistente)
- [Al cerrar sesión, el asistente vuelve a BYO](#al-cerrar-sesión-el-asistente-vuelve-a-byo)
- [Privacidad](#privacidad)

## Principio: un preset más

La capa LLM ya habla con proveedores OpenAI-compatible con `baseUrl` propio
(`electron/ai/llm/presets.ts`), así que el plan gestionado es un preset más (`noteflow`) que apunta
a un proxy propio, no una implementación nueva. El cliente del chat y del catálogo:
`.agents/context/ai/llm-chat.md` § "Catálogo de modelos de NoteFlow AI".

## Proxy ai-proxy

Edge Function `supabase/functions/ai-proxy` (Deno, cero dependencias, lógica pura en `logic.ts`
testeada en `tests/supabase/ai-proxy.test.ts`), desplegada **con verify JWT**. Expone
`POST /chat/completions` y `GET /models` OpenAI-compatible, más `GET /usage` y `POST /autocomplete`
propios.

### Pipeline del chat

Por petición, en este orden: access token → `user_id` vía `/auth/v1/user` (401) → entitlement
`ai`/`bundle` activa en `subscriptions` con el service role (403 OpenAI-shaped) → body leído con tope
de tamaño (413 `request_too_large`) → JSON válido, modelo servido o alias de uno retirado (400
`model_not_allowed`) y `messages` no vacío → **reserva** con la RPC `reserve_ai_cost` (429
`monthly_quota_exceeded` / 429 `too_many_concurrent_requests`) → OpenRouter con la key del servidor →
**liquidación** de la reserva. Las cabeceras `X-NoteFlow-Tokens-Used/Limit` van en unidades legacy
(§ "Forma de /usage").

### Body reenviado: allowlist

El body que llega a OpenRouter es una allowlist (`UPSTREAM_ALLOWED_FIELDS`); todo lo demás se
descarta, en particular `models`/`route` (fallback a modelos fuera de la lista), `provider`,
`plugins`, `web_search_options` y el `reasoning` del cliente. El proxy además:

- pone `model` = el id resuelto (alias ya reescrito);
- inyecta `reasoning: {effort}` cuando la fila del catálogo tiene `reasoning_effort` (el razonamiento
  lo controla solo el servidor);
- fija **siempre** `max_tokens` con `clampMaxTokens` (§ "Topes");
- fuerza `usage: {include: true}`, que añade el bloque `usage` (con `cost`) al último chunk SSE.

Los `messages` viajan tal cual, así que los `reasoning_details` que el cliente reenvía en los turnos
de tool calls llegan a OpenRouter. El stream vuelve en passthrough mientras un `tee()` lo escanea
(`createSseUsageScanner`) para liquidar.

### Errores del upstream

Nunca se reenvían tal cual (pueden llevar nombres de proveedor, datos de crédito o ids internos):
`mapUpstreamError` los loguea y devuelve un error OpenAI-shaped (la tabla está en su comentario). Los
dos errores de imagen conservan el literal `image_url` y el status 400 a propósito:
`friendlyChatError` (`electron/main.ts`) depende de ellos. Un 402 de OpenRouter (el operador sin
crédito) se devuelve como el 502 genérico pero se loguea como `OPENROUTER OUT OF CREDIT (402)`.

### Variables de entorno

`OPENROUTER_API_KEY` (secreto), `AI_MONTHLY_BUDGET_USD` (§ "Cuota por coste real"),
`AI_ALLOWED_MODELS` (§ "Restricción de emergencia"), `AI_MAX_INFLIGHT` (default 3),
`AI_AUTOCOMPLETE_MODEL` y `AI_AUTOCOMPLETE_SHARE` (§ "Autocompletado en el editor"). Un valor inválido
cae al default. `AI_MONTHLY_TOKENS` ya no se lee.

### Orden de despliegue

Siempre la migración antes que la función: una `ai-proxy` nueva sin su migración responde 500 (llama
a RPC o columnas que no existen), mientras que las migraciones se escriben para que la función vieja
siga funcionando con el esquema nuevo (p. ej. `usage_events.pending` tiene default `false` para que
las filas que inserta la función vieja no cuenten como reservas en vuelo). Pasos y procedimientos del
operador: `supabase/README.md` § 6.

## Catálogo de modelos en BD

El catálogo del plan es la tabla `public.ai_models` (precio de lista de OpenRouter en USD por 1M
tokens, `images`, `enabled`, `sort_order`, `reasoning_effort`, `recommended`, `replaced_by`).
`quota_multiplier` es obsoleta: sigue NOT NULL, los inserts nuevos ponen 1 y nadie la lee. RLS sin
políticas y grants revocados: solo la lee el proxy con el service role. Los precios nunca salen del
servidor.

### Añadir y retirar modelos

- **Añadir = insertar una fila con precios:** el proxy lo sirve en ≤ 60 s y la app lo muestra al
  siguiente refresco del catálogo, sin redeploy ni release (`supabase/README.md` § 6). Conviene
  hacerlo como **migración versionada de solo datos** (como la 0019) para que el repo registre el
  catálogo vivo.
- **Retirar = `enabled = false` + `replaced_by = <sucesor>`:** el proxy reescribe al sucesor las
  peticiones al id retirado, así que nadie recibe 400. Retirar siempre con sucesor; sin él, el primer
  mensaje con ese modelo falla con 400 `model_not_allowed` hasta que el cliente refresca el catálogo
  (lo fuerza ese mismo 400 en `friendlyChatError`).
- **Nada sigue automáticamente las versiones nuevas de OpenRouter:** si nadie toca la tabla, el plan
  sirve los mismos modelos indefinidamente. Revisarla va en el checklist de release
  (`.agents/context/release.md` § "Checklist completo").
- **El orden importa:** el primer modelo es el de por defecto de facto (`suggestedModels[0]`).

### Lectura y respaldo en el proxy

`getModelCatalog` (`ai-proxy/index.ts`) lee **todas** las filas (también las deshabilitadas, por su
`replaced_by`) con caché por isolate de 60 s. `catalogFromRows` se queda con las `enabled` y descarta
filas malformadas, incluida una habilitada **sin precio** (no se podría estimar su reserva).
`resolveModelAliases` sigue cada cadena de `replaced_by` (máx. 4 saltos, ciclos descartados) hasta un
modelo servido; si no llega, no hay alias. Si la consulta falla, se usa el último catálogo bueno del
isolate; si la tabla no tiene filas usables, el de respaldo. El mismo catálogo da allowlist, alias,
precios (para reservar y liquidar la misma petición), esfuerzo de razonamiento y el cuerpo de
`GET /models` (con `images`, `recommended` y `cost_index`, nunca precios).

### Restricción de emergencia

`AI_ALLOWED_MODELS` (`applyAllowedModelsOverride`) solo puede **restringir** el catálogo, nunca añadir
(un modelo fuera de la tabla no tendría precio para estimar la reserva). Si ningún id coincide se
ignora entera, para no dejar el plan sin modelos. Un alias cuyo sucesor quede fuera no se resuelve.
Es la palanca sin BD; la forma normal de retirar es `enabled = false`.

## Upstream OpenRouter

Único upstream: una key, cientos de modelos y cambiar el catálogo sin tocar infraestructura, a
cambio de ~5 % de sobrecoste (asumido). Todos los modelos del catálogo curado admiten tool calling y
visión; la visión por modelo la refina `providerCapabilities(preset, activeModel)` con el `images`
del catálogo efectivo. El catálogo vivo es la tabla (`supabase/migrations/0019_ai_models_gpt6.sql`
es la última que lo cambió); `deepseek/deepseek-v4.1-flash-1017` es el recomendado.

- **Tarifa punta de DeepSeek** (×2 en franjas UTC entre semana): la tabla guarda el precio base y el
  cobro real lo da `usage.cost`.
- **Dos catálogos de respaldo idénticos:** `FALLBACK_MODEL_CATALOG` + `FALLBACK_MODEL_ALIASES`
  (`ai-proxy/logic.ts`) y `NOTEFLOW_AI_MODELS` + `NOTEFLOW_AI_MODEL_META` (`presets.ts`), fijados por
  `tests/supabase/ai-catalog-mirror.test.ts` (el `costIndex` del cliente = el `cost_index` del proxy).
  Reflejan el catálogo que dejan las migraciones listadas en `CATALOG_MIGRATIONS` del test (hoy 0013
  + 0019), no el vivo. Una migración de catálogo nueva no los rompe, pero el respaldo se queda atrás:
  para ponerlo al día se añade la migración a esa lista y se cambian las dos constantes; la del proxy
  solo llega con un redeploy de `ai-proxy` y la de la app con una release.
- **Builds de QA anteriores al catálogo en BD** (`main` antes de b74fad0, que dicen "2.0.0") traen el
  catálogo hardcodeado; los alias `replaced_by` los mantienen funcionando. Ninguna release pública
  lleva el plan sin catálogo en BD, así que es comodidad para QA, no un contrato con usuarios.

## Cuota por coste real

La cuota mensual es un **presupuesto de coste real en USD por usuario** (`AI_MONTHLY_BUDGET_USD`,
default $2). Cada petición descuenta lo que OpenRouter cobró (`usage.cost`), que ya incluye
razonamiento, descuentos de caché y tarifas punta. Un modelo caro gasta el presupuesto antes; no hay
multiplicadores que mantener alineados con los precios. Decisión, con el análisis del coste en el
peor caso: `.agents/decisions/monetization-ai-cost-quota.md`.

### Unidad en BD

`usage_events.quota_usd`: estimación mientras la fila está `pending`, coste real al liquidar, 0 al
liberar. Consumo del mes = `sum(coalesce(quota_usd, cost_usd, 0))` más el gasto de autocompletado
(`ai_autocomplete_daily.cost_usd`), en las RPC `get_month_cost` y `reserve_ai_cost`. Las filas
anteriores a la 0013 cuentan por su `cost_usd`. `get_month_usage`, `reserve_ai_usage` y las columnas
de la cuota en tokens no se borran (permiten revertir la función); `quota_tokens` se sigue rellenando
con los tokens reales sin ponderar.

### Sin tolerancia sobre el presupuesto

`reserve_ai_cost` rechaza con `'quota'` si `used >= límite` **o** si `used + estimación > límite`
(espejo puro `computeQuota`). Con poco saldo un modelo caro se bloquea antes que uno barato, por eso
el texto del 429 (`chatErrors.quotaExceeded`) dice "agotada o lo que queda no basta para esta
petición — prueba con un modelo más barato".

### cost_index

`GET /models` da por modelo el coste de un mensaje típico (`0,9 × price_in + 0,1 × price_out`, ~90 %
entrada en el chat agéntico) relativo al modelo `recommended`, redondeado, mínimo 1 (`costIndexes`).
El cliente etiqueta "(≈N× quota)" desde 2. Ni `/models` ni `/usage` exponen USD y la app nunca los
muestra; aun así el usuario puede leer sus propias filas de `usage_events` (con `cost_usd`) por la
policy de lectura de la 0003: no son secretos.

### Forma de /usage

`GET /usage` y las cabeceras `X-NoteFlow-Tokens-*` devuelven `{used, limit}` en **unidades legacy**
(`legacyUsageUnits`): `limit = 3.000.000` y `used` = fracción gastada × 3.000.000, para que los
builds de QA anteriores, que pintan "X / 3M tokens", sigan mostrando el porcentaje exacto. Solo el
cociente significa algo; la app actual solo usa el cociente.

## Coste acotado: reserva, concurrencia y topes

Si la cuota solo se comprobase al entrar y se midiese al acabar, cientos de peticiones en paralelo
pasarían todas el check, y una petición que supera el wall clock de la Edge Function moriría antes del
chunk de `usage` sin medirse nunca. Por eso se reserva antes de reenviar.

### Topes

- `MAX_OUTPUT_TOKENS = 8192` (`clampMaxTokens`): ausente o inválido → 8192, nunca "sin fijar", que
  dejaría a OpenRouter usar el máximo del modelo.
- `MAX_BODY_BYTES = 8 MiB`, comprobado por `Content-Length` **y** contando al leer (el header puede
  mentir o faltar). 8 MiB y no 4 porque el chat reenvía las imágenes de toda la conversación en cada
  turno: con 4 MB una sola foto de móvil ya daría 413. El tope protege la memoria del isolate; el
  coste lo acota la reserva.

### Estimación

`estimateReservationUsd`: entrada ≈ bytes del body / 4, salvo que cada parte `image_url` cuenta una
tarifa plana `IMAGE_PART_TOKENS = 1600` (el techo de Anthropic) en vez de su base64: si no, una
captura de 2 MB reservaría ~500k tokens y, si el `usage` no llegase, se cobrarían. Reserva = entrada ×
precio de entrada + `max_tokens` recortado × precio de salida, a precio de lista. Puede quedarse corta
frente al cobro real (tarifa punta, contexto largo, texto CJK); la liquidación cobra lo real.

### Reserva

RPC `reserve_ai_cost` (security definer, solo service role): `pg_advisory_xact_lock` por usuario (las
peticiones paralelas del mismo usuario se serializan en el check; la clave es la misma que la de
`reserve_ai_usage`, para que también se serialicen entre función vieja y nueva durante un despliegue),
`'quota'` por § "Sin tolerancia sobre el presupuesto", `'concurrency'` si ya hay `AI_MAX_INFLIGHT`
filas `pending` de menos de 10 min (`RESERVATION_STALE_MINUTES`, mayor que el wall clock). Si pasa,
inserta la fila `pending` con la estimación.

### Liquidación y liberación

- **Liquidación:** `PATCH usage_events?id=eq.<id>&pending=eq.true`, una sola por construcción (un
  segundo PATCH no casa ninguna fila), con el coste real (`computeCostUsd`: `usage.cost` o tokens
  reales × precio de lista). Si el stream acaba sin `usage` pero se vio el id de generación, se
  consulta best-effort `GET /api/v1/generation` de OpenRouter.
- **Sin nada que medir**, la reserva se queda (pending, estimación cobrada) y se loguea: cubre el
  isolate matado, donde ni la consulta corre. Pasados 10 min deja de contar para la concurrencia pero
  sigue contando para la cuota.
- **Liberación:** si OpenRouter responde no-OK o el `fetch` lanza, se asume que no facturó y la fila se
  liquida a 0 (no se borra, para que el intento fallido quede auditable). Riesgo residual: si la
  conexión se corta después de enviar la petición, OpenRouter puede haber cobrado sin que se mida.

### Exceso máximo y efectos para el usuario

- El exceso sobre el presupuesto solo puede venir de que la estimación se quede corta, y está acotado
  por peticiones en vuelo (≤ `AI_MAX_INFLIGHT`) × error de estimación, una vez por usuario y mes.
- Una petición que falla a mitad de stream sin `usage` ni generación consultable cuesta la
  estimación completa.
- **Parar y reenviar** 3 veces seguidas puede dar 429 `too_many_concurrent_requests`: abortar en el
  cliente no cancela el upstream (la rama de medición del `tee()` sigue leyendo), así que la reserva
  sigue `pending` hasta que OpenRouter termina (~1-2 min).

## Endpoint GET /usage

Devuelve `{used, limit}` en unidades legacy y, desde la 0018, `autocomplete: {used, limit}`
(§ "Uso del autocompletado en /usage"). Resuelve el token a `user_id` **sin gate de entitlement**:
ver el consumo es inocuo y sigue siendo útil tras caducar la suscripción. Lo consume el IPC
`ai:llm-usage` (devuelve `null` ante cualquier fallo y la UI oculta la barra) para la barra de
porcentaje de la sección NoteFlow AI de `LlmConfigView`.

## Autocompletado en el editor

`POST /autocomplete` (migración 0018): texto fantasma mientras se escribe, solo para quien tiene
NoteFlow AI (mismo auth y entitlement que el chat). El cliente está en
`.agents/context/ai/autocomplete.md`.

### Contrato

`Authorization: Bearer <access token>`, body `{ before, after?, title?, section?, sections? }`: texto
antes y después del cursor y, opcional, de qué va la nota (título, sección en curso y nombres de las
otras secciones); cualquier otro campo se ignora. Respuesta 200: el SSE de OpenRouter en passthrough
(`chat.completion.chunk`), sin cabeceras `X-NoteFlow-Tokens-*`.

### El servidor construye la petición

El cliente no elige prompt, modelo ni parámetros: `buildAutocompleteBody` los fija, así que cambiar el
prompt afecta también a los clientes antiguos (solo hace falta redesplegar `ai-proxy`).

- **Prompt** (`AUTOCOMPLETE_SYSTEM_PROMPT`): continuar solo el resto de la frase o del ítem en curso,
  en el idioma de la línea actual aunque la nota esté en otro.
- **Mensaje** (`buildAutocompleteUserMessage`): la nota con `<CURSOR/>` y, aparte, la línea en curso
  en `<line>`. Repetir la línea mantiene al modelo en la palabra a medias y en su idioma en notas con
  idiomas mezclados. El bloque `<about>` (título y secciones) va delante solo si el cliente lo manda;
  sin él, el mensaje es idéntico al de un cliente antiguo.
- **Protocolo de marcador:** la respuesta empieza por `+` si termina la palabra a medias o por `_` si
  empieza palabra nueva, porque el modelo nunca manda un espacio inicial fiable. Lo interpreta y lo
  quita el cliente (`cleanSuggestion`); el proxy no toca el stream.
- **Razonamiento desactivado** (`reasoning: {effort: 'none'}`): Haiku a veces razonaba, agotaba los
  tokens de salida y devolvía vacío. `AUTOCOMPLETE_MAX_TOKENS = 96` queda por encima del tope de
  palabras del cliente para que una frase larga no la corten los tokens.

### Recorte y topes

`trimAutocompleteContext` deja `before` en sus últimos 2.000 caracteres y `after` en sus primeros 300
(sin partir un par sustituto): es lo que acota el coste de entrada mande lo que mande el cliente.
Body de más de 32 KiB → 413 `request_too_large`: el cliente recorta antes de enviar.

### Bloque about

Ampliación compatible del contrato (`sanitizeAutocompleteAbout`). Los campos son pistas: un valor de
tipo incorrecto se ignora, nunca es 400. Cada nombre se sanea a una sola línea, sin caracteres de
control ni de formato Unicode, **sin `<` ni `>`** (un nombre no debe poder abrir ni cerrar las
etiquetas del mensaje) y con topes de longitud y de número de secciones. El cliente no manda nombres
de secciones ocultas a la IA.

Cuánto contexto manda el cliente y por qué (1.500 caracteres + nombres de la nota, medido contra
`/autocomplete`): `.agents/decisions/ai-autocomplete-context.md`. Coste medido con notas largas:
~$0,000128 por sugerencia.

### Errores del autocompletado

OpenAI-shaped: 400 `invalid_request` (JSON inválido, `before` ausente o vacío, `after` no string;
`null` cuenta como ausente) · 413 `request_too_large` · 429 `autocomplete_quota_exceeded` (techo del
autocompletado) · 429 `monthly_quota_exceeded` (presupuesto total) · 500 `quota_check_failed` /
`not_configured` · los del upstream por `mapUpstreamError`. Nunca 429 `too_many_concurrent_requests`.

### Modelo del autocompletado

`AI_AUTOCOMPLETE_MODEL` (default `anthropic/claude-haiku-5.5`). No pasa por el catálogo del chat: se
usa aunque no esté `enabled` y no le afecta `AI_ALLOWED_MODELS`. Si no llega `usage.cost`, se cobra a
precio de lista de **su fila de `ai_models`** (habilitada o no) o, sin fila, al precio de Haiku
(`AUTOCOMPLETE_FALLBACK_PRICE`). Si se cambia por un modelo más caro, darle fila en `ai_models`
(puede quedarse `enabled = false`).

### Techo del 30 % sin reserva

El autocompletado puede gastar como máximo `AI_AUTOCOMPLETE_SHARE` (default 0,3) del presupuesto
mensual; el chat sigue pudiendo usar el 100 % y el gasto de autocompletado cuenta dentro del total.
Decisión pura `decideAutocompleteQuota`: la cuota total gana sobre el techo. Con $2 son ~4.700
sugerencias al mes con notas largas.

- **Sin reserva:** el chat reserva porque una petición puede costar dólares; aquí la más cara posible
  cuesta ≤ ~$0,00045 (lo fija un test con todos los topes llenos). Basta una lectura previa
  (`get_autocomplete_budget`, sin lock ni fila `pending`) y sumar el coste real al terminar. Así
  teclear no ocupa hueco de `AI_MAX_INFLIGHT` ni toma el advisory lock del usuario (no retrasa el
  chat). Exceso posible: las peticiones en vuelo al alcanzar el techo × esa cota.
- **La cota no es estricta para CJK:** el recorte es por caracteres y un carácter CJK son más tokens
  que uno latino (también en el bloque `<about>`).
- **Tabla agregada, no una fila por sugerencia:** `ai_autocomplete_daily`, una fila por usuario y día
  UTC, escrita por la RPC `record_autocomplete_cost` (upsert que suma). Motivo: un usuario genera
  cientos de sugerencias al día y el plan gratis de Supabase da 500 MB; `usage_events` no recibe
  ninguna fila del autocompletado. Tiene FK `on delete cascade`, por eso está en `USER_DATA_TABLES` de
  `delete-account`.

### Medición del autocompletado

Como el chat (`tee()` + `createSseUsageScanner`) y al acabar `record_autocomplete_cost`. **Abortar en
el cliente** (lo habitual: el usuario sigue tecleando) no cancela el upstream, así que la sugerencia
se genera entera y se cobra. Sin `usage` se registra una estimación; si el upstream falla antes de
generar no se registra nada; un fallo de la RPC solo se loguea.

### Uso del autocompletado en /usage

`autocomplete: {used, limit}` en las mismas unidades legacy (`limit = share × 3.000.000`), así que
`used / limit` es la fracción del techo gastada y `used` es parte del total. Si
`get_autocomplete_budget` falla, `/usage` responde sin el campo: el cliente lo trata como opcional.

### Despliegue del autocompletado

Orden para un proyecto nuevo: (1) `0018_ai_autocomplete.sql`, que sola no rompe el proxy desplegado
(`get_month_cost` y `reserve_ai_cost` conservan firma y forma; lo fija
`tests/supabase/ai-autocomplete.test.ts`); (2) `ai-proxy`; (3) `delete-account`, que desplegada antes
que la migración respondería 500 `delete_failed`; (4) opcionalmente los secretos
`AI_AUTOCOMPLETE_*`. La función nueva sin la migración da 500 `quota_check_failed` solo en
`/autocomplete`.

### Calidad medida

`reasoning: {effort: 'none'}` desactiva de verdad el razonamiento de Haiku (0 `reasoning_tokens`), y
las peticiones abortadas por el cliente sí se registran. Fallo residual conocido: "presu" → `+uesto`
en ~1 de cada 3 (el modelo se come una letra; sin solución en el prompt). Sin probar: el borrado de
cuenta con `ai_autocomplete_daily` llena.

## Cliente: preset noteflow

`noteflow` es el primero de `presets.ts` (`impl: 'openai'`, `baseUrl` = `AI_PROXY_URL` de
`electron/cloudConfig.ts`, `needsKey: false`). `presetOf()` con un id desconocido cae en `anthropic`,
no en `PRESETS[0]`, y `DEFAULT_LLM_CONFIG.active` sigue siendo `'anthropic'`: el preset gestionado
nunca secuestra la configuración de usuarios existentes.

### Credencial

Un access token fresco por petición: `resolveConfigAsync()` (`electron/ai/llm/index.ts`) llama a
`account.getAccessTokenResult()` y, sin token, da el motivo real (sin sesión, sin red, llavero
bloqueado, servicio caído; `managedTokenFailureMessage`). `toPublic().configured` exige sesión y
(`ai` o entitlements desconocidas), por `isManagedAiUsable`; el proxy decide con su 403.

### Endpoint fijado

Como la credencial es el access token de Supabase, un preset con `editableBaseUrl: false` ignora
cualquier `byPreset.<id>.baseUrl` guardado (`effectiveBaseUrl`) y `ai:llm-set-config` no lo persiste
(`acceptsBaseUrl`): si no, el token podría acabar en otro host.

### Errores del proxy en el chat

Solo con `noteflow` activo, `friendlyChatError` (`electron/main.ts`) traduce el 401 del proxy a
"vuelve a iniciar sesión" (e invalida el access token) y el 403 a "suscripción inactiva" (y refresca
entitlements); el 429 de cuota va por su código `monthly_quota_exceeded`. Con un proveedor BYO un
401/403 conserva su texto crudo (es una API key mala). Clasificación pura en
`electron/ai/llm/managedErrors.ts`; textos en `electron/i18n.ts` (`chatErrors`).

### Hueco abierto: imágenes y errores sin traducir

El selector de adjuntos acepta imágenes de hasta 10 MB (`PROFILE_FILE_MAX_BYTES` en
`electron/main.ts`) y el chat reenvía las de toda la conversación en cada turno, así que una foto de
~6,3 MB (o dos de móvil) da un **413 permanente** en esa conversación, que el usuario ve como
`HTTP 413 — {json}` crudo. `friendlyChatError` tampoco traduce `request_too_large`,
`too_many_concurrent_requests`, `context_length_exceeded`, `upstream_error` ni `image_too_large`.
Pendiente: limitar o reescalar las imágenes para el preset `noteflow` y mapear esos códigos a i18n.

### Rotación del catálogo en el cliente

El modelo guardado puede quedar obsoleto. `effectiveModel()` (`electron/ai/llm/index.ts`), en los
presets con catálogo curado (`modelMeta`, hoy solo `noteflow`), usa `suggestedModels[0]` (el
recomendado) si el guardado no está en el catálogo efectivo, solo en memoria. El cliente no recibe
los alias (`GET /models` no los incluye), así que cae al recomendado aunque el sucesor sea otro:
aceptado por el propietario; seguir `replaced_by` en el cliente sería un cambio de app por decidir.
En los presets BYO el modelo es libre y no se toca. Capabilities: imágenes según el modelo activo;
PDF no.

## Selector de fuente del asistente

`LlmConfigView` presenta las fuentes como una lista con tres filas con radio (NoteFlow AI, Your API
key, Local model), con un resumen honesto junto al título ("Not set up" si el proveedor activo no
puede responder). El preset `noteflow` no aparece en ningún `<select>`. "Use NoteFlow AI" solo se
ofrece con entitlement `ai` (o plan sin verificar); sin sesión o sin plan, la fila lleva a
`PlanDetail` (`.agents/context/monetization/plans.md` § "Bloque de planes"). Detalle del selector:
`.agents/context/ai/llm-chat.md` § "Ajustes del asistente".

**Reactividad de la config LLM:** el store `aiChatStore` recarga con `loadConfig()` ante
`onAccountStatusChanged` y `onAiLlmPresetsChanged` a nivel de **ventana** (`App.tsx` y
`AiChatWindowApp.tsx`), no de panel, para que todos los chats reflejen al momento el cambio de
`active` que hace main al cerrar sesión, suscribirse o perder el plan. Si `active` cambia, `loadConfig`
vacía `models` (eran del proveedor anterior).

## Al cerrar sesión, el asistente vuelve a BYO

Sin sesión el preset `noteflow` está roto (401), así que el sign-out revierte `settings.aiLlm.active`
al último proveedor no gestionado (`settings.aiLlm.lastByoProvider`, que escribe `withActiveProvider()`
en los dos sitios que activan el plan gestionado: las activaciones automáticas de `main.ts` y el
`ai:llm-set-config` de la UI) o a `'anthropic'` (`byoFallbackProvider()`). Las keys BYO viven en
`byPreset` y no se tocan, así que volver es inmediato. El dato llega al renderer como
`LlmConfigPublic.lastByoProvider`, para que las cards "Your API key" / "Local model" preseleccionen
ese proveedor. Encendido al volver a entrar: `.agents/context/monetization/plans.md` § "Al iniciar sesión".

## Privacidad

El índice RAG sigue siendo 100 % local; al proxy viaja lo mismo que a cualquier proveedor con key
propia (pregunta + fragmentos recuperados). Las secciones ocultas a la IA y las notas cifradas quedan
fuera del índice y nunca salen. La IA gestionada no pasa por la nube de notas: son subsistemas
independientes. Esto es lo que deben decir la UI y la web.
