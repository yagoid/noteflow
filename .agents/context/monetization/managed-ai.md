# NoteFlow AI: IA gestionada

## 3. NoteFlow AI — IA gestionada (IMPLEMENTADA, fase 4.1)

**Principio: el cliente ya sabe hablar con esto.** La capa LLM soporta proveedores
OpenAI-compatible con `baseUrl` propio (`electron/ai/llm/presets.ts`), así que el plan gestionado
es **un preset más**, no una implementación nueva.

- **Servidor — Edge Function `supabase/functions/ai-proxy`** (Deno, cero dependencias; lógica pura
  en `logic.ts`, testeada en `tests/supabase/ai-proxy.test.ts`) exponiendo `POST
  .../ai-proxy/chat/completions` + `GET .../ai-proxy/models` OpenAI-compatible (más `GET /usage` y
  `POST /autocomplete`, propios de NoteFlow — ver sus apartados abajo). Pipeline del chat por
  request (orden del código **desde la 0009**; la versión desplegada hoy comprueba la cuota antes
  de leer el body y mide solo al final — ver "Coste acotado"): resuelve el access token del caller
  a `user_id` vía `/auth/v1/user` (401 si inválido) → entitlement `ai`/`bundle` activo consultando
  `subscriptions` con el service role (403 con error OpenAI-shaped si no) → **lee el body con
  tope de tamaño** (413 `request_too_large`) → JSON válido, **modelo servido o alias de uno retirado**
  (`resolveRequestedModel`: un id retirado con sucesor se **reescribe** al sucesor — ver "Cuota por
  coste real" —; si no, 400 `model_not_allowed`) y `messages` array no vacío → `buildUpstreamBody` →
  **reserva** vía RPC `reserve_ai_cost` (0013; 429 `monthly_quota_exceeded` / 429
  `too_many_concurrent_requests`; 500 si la RPC falla; cabeceras
  `X-NoteFlow-Tokens-Used`/`X-NoteFlow-Tokens-Limit` con el `used` de la RPC **en unidades legacy**,
  como `GET /usage`) → forward a **OpenRouter** con la key del servidor → **liquidación** de la
  reserva. El body
  reenviado es una **allowlist** (`UPSTREAM_ALLOWED_FIELDS`: `model`, `messages`, `stream`,
  `max_tokens`, `tools`, `tool_choice`, `temperature`, `top_p`, `stop`, `seed`, `response_format`,
  `parallel_tool_calls`; todo lo demás se descarta — en particular `models`/`route` (fallback a
  modelos fuera de la lista), `provider`, `preset`, `plugins`, `web_search_options`, el `reasoning`
  **del cliente**, `n`, `transforms`, `stream_options`), con `model` = el id resuelto (alias ya
  reescrito), `reasoning: {effort}` **inyectado por el proxy** cuando la fila del catálogo tiene
  `reasoning_effort` (control solo del servidor), `max_tokens` **siempre** fijado a
  `clampMaxTokens(cliente)` y `usage: {include: true}` forzado (extensión que añade el bloque
  `usage` —con `cost`— al último chunk SSE). El stream se devuelve en **passthrough** mientras un
  `tee()` lo escanea (`createSseUsageScanner`: solo hace `JSON.parse` de las líneas que contienen
  `"usage"` y de las primeras hasta conocer el id de generación) y al acabar liquida la fila de
  `usage_events` (tabla de la 0003; `pending`, `cost_usd`, `generation_id` de la 0009; `quota_usd`
  de la 0013 — ver "Cuota por coste real"). Los `messages` viajan tal cual, así que los
  `reasoning_details` que el cliente reenvía en los turnos de tool calls llegan a OpenRouter (ver
  `.agents/context/ai/llm-chat.md` § chat agéntico). Los **errores del upstream nunca se reenvían tal
  cual**: `mapUpstreamError` los loguea y devuelve uno de tres errores OpenAI-shaped — 4xx que
  menciona imagen/`image_url`/vision/multimodal/"unknown variant" → 400 `image_input_unsupported`
  (mensaje con el literal `image_url`, del que depende `friendlyChatError` en `electron/main.ts`);
  4xx de longitud de contexto → 400 `context_length_exceeded`; el resto → 502 `upstream_error`
  genérico. Un **402** de OpenRouter (el operador sin crédito) es el 502 genérico pero se loguea
  como `ai-proxy: OPENROUTER OUT OF CREDIT (402)`. Se despliega **con verify JWT** (default; a
  diferencia del webhook). Env: `OPENROUTER_API_KEY` (secreto), `AI_MONTHLY_BUDGET_USD`
  (presupuesto mensual por usuario en **USD de coste real**, default 2, admite decimales; un valor
  inválido → default; `AI_MONTHLY_TOKENS` ya no se lee), `AI_ALLOWED_MODELS` (opcional:
  **restricción de emergencia** del catálogo — ver "Catálogo de modelos en BD"), `AI_MAX_INFLIGHT`
  (default 3) y, para el autocompletado, `AI_AUTOCOMPLETE_MODEL` y `AI_AUTOCOMPLETE_SHARE` (ver
  "Autocompletado en el editor").
- **Catálogo de modelos en BD (migraciones 0012 + 0013; desplegado el 2026-10-24 con `ai-proxy`
  v11):** el catálogo del plan es la tabla `public.ai_models` (`id` text PK,
  `images` **sin default**, `enabled`, `sort_order`, `created_at`; de la 0013: `price_in_usd` /
  `price_out_usd` — precio de **lista** de OpenRouter en USD por 1M tokens, ≥ 0 —,
  `reasoning_effort` — `none|minimal|low|medium|high` o null —, `recommended` y `replaced_by` — FK
  a otra fila, el sucesor de un modelo retirado —; `quota_multiplier` (0012) queda **obsoleto**:
  sigue NOT NULL y los inserts nuevos ponen 1, nadie lo lee). RLS **sin políticas** + grants
  revocados a anon/authenticated — solo la lee el proxy con el service role, vía PostgREST como
  `subscriptions`. **Añadir un modelo = insertar una fila** (con precios): el proxy lo sirve en
  ≤ 60 s y la app (desde la versión que descarga el catálogo; las anteriores nunca lo ven hasta
  actualizar) lo muestra en el picker al siguiente refresco, sin redeploy ni release (procedimiento
  en `supabase/README.md` § 6). Lo que **no** hay es nada automático que siga las versiones nuevas
  de OpenRouter: si nadie toca la tabla, el plan sigue sirviendo los mismos modelos (los
  `gpt-5.6-*` de la 0013 se sirvieron hasta el 2026-12-02, con `gpt-6-luna` publicado desde
  septiembre; los cambió a mano la 0019); revisarla va en el checklist de release (`release.md`,
  paso 1). Un cambio así conviene dejarlo como **migración versionada de solo datos** (como la
  0019), aplicada con `supabase db push`, para que el repo registre el catálogo vivo. **Retirarlo = `enabled = false` + `replaced_by = <sucesor>`**: el
  proxy reescribe al sucesor las peticiones al id retirado, así que nadie recibe 400 (ver "Upstream
  OpenRouter" abajo). Proxy (`ai-proxy/index.ts` `getModelCatalog`): lee **todas** las filas
  (también las deshabilitadas, por su `replaced_by`) con **caché en memoria por isolate de 60 s**
  (`CATALOG_TTL_MS`, lectura en vuelo compartida); `catalogFromRows` (`logic.ts`, pura) se queda con
  las filas `enabled`, ordenadas por `sort_order` (empate → id), y descarta filas malformadas —
  **incluida una fila habilitada sin precio** (no se podría estimar su reserva) o con un
  `reasoning_effort` desconocido —; `aliasEdgesFromRows` recoge las aristas `id → replaced_by`. Si
  la consulta **falla** → el último catálogo bueno que vio ese isolate, o el de respaldo si no hay;
  si la tabla **no tiene filas usables** → el de respaldo `FALLBACK_MODEL_CATALOG` +
  `FALLBACK_MODEL_ALIASES` (`logic.ts`, = catálogo y retiradas de la 0013 = constantes del cliente;
  lo fija `tests/supabase/ai-catalog-mirror.test.ts`). De ese catálogo salen la **allowlist** + los
  **alias** (`resolveModelAliases`: cada id retirado sigue su cadena de `replaced_by` — máx.
  `MAX_ALIAS_HOPS = 4` saltos, ciclos descartados — hasta un modelo **servido**; si no llega, no hay
  alias y ese id da 400), los **precios** (el mismo catálogo `served` se usa para reservar y para
  liquidar una petición), el **esfuerzo de razonamiento** inyectado y el cuerpo de **`GET /models`**
  (lista OpenAI con `images`, `recommended` y `cost_index` por entrada — **nunca** los precios), que
  es lo que el cliente cachea como su catálogo (`.agents/context/ai.md` → "Catálogo de modelos de
  NoteFlow AI"). **`AI_ALLOWED_MODELS`** (`applyAllowedModelsOverride`) solo puede **restringir**:
  se sirven los modelos del catálogo cuyo id esté en la lista, en el orden y con los metadatos del
  catálogo; un id que no esté en el catálogo se ignora (no puede **añadir** modelos: no tendría
  precio con el que estimar la reserva), y si **ninguno** coincide se ignora la variable entera (log
  `AI_ALLOWED_MODELS matches no catalog model`) para no dejar el plan sin modelos. Un alias cuyo
  sucesor quede fuera por la restricción **no** se resuelve. Con la tabla, la forma normal de
  retirar un modelo es `enabled = false`; la variable queda como palanca sin BD.
- **Coste acotado — reserva + concurrencia + topes (migración 0009, pasada a USD en la 0013;
  desplegado con la 0009 el 2026-10-21; la versión en USD, con la 0013 el 2026-10-24, ver "Cuota
  por coste real"):** antes, la cuota se comprobaba
  (`used >= limit`) y el consumo solo se insertaba al terminar el stream, así que (a) cientos de
  peticiones en paralelo con `max_tokens` enorme pasaban todas el check, y (b) una petición que
  supera el wall clock de la Edge Function (150-400 s) moría antes del chunk de `usage` y no se
  medía nunca. Ahora:
  - **Topes** (`logic.ts`): `MAX_OUTPUT_TOKENS = 8192` (`clampMaxTokens`: entero en [1, 8192];
    ausente/inválido → 8192, nunca "sin fijar", que dejaría a OpenRouter usar el máximo del
    modelo; el cliente manda 4096, 6144 el generador de perfil). `MAX_BODY_BYTES = 8 MiB`,
    comprobado por `Content-Length` (rechazo temprano) **y** contando bytes al leer el stream
    (`readBodyWithLimit`; el header puede mentir o faltar). 8 MiB y no ~4 MB porque el cliente
    acepta imágenes de hasta 10 MB y reenvía las imágenes de toda la conversación en cada turno:
    con 4 MB una sola foto de móvil (3-5 MB → 4-7 MB en base64) ya daría 413. El tope protege la
    memoria del isolate; el coste lo acota la reserva.
  - **Estimación** (`estimateReservationUsd`, en USD): entrada (`estimateInputTokens`) ≈ bytes
    UTF-8 del body serializado / 4, salvo que cada parte `image_url` cuenta una tarifa plana
    **`IMAGE_PART_TOKENS = 1600`** (techo de Anthropic ≈ 1,15 MP; por encima de los 765 de OpenAI a
    1024²) en vez de su base64 — si no, una captura de 2 MB reservaría ~500k tokens y, si el `usage`
    no llegara, se le cobrarían al usuario —; reserva = `(entrada × price_in + max_tokens recortado ×
    price_out) / 1e6` con los precios de lista del modelo. Puede quedarse **corta** frente al cobro
    real cuando el proveedor recarga sobre el precio de lista (tarifa punta de DeepSeek, tramos de
    contexto largo) — la liquidación cobra entonces lo real.
  - **RPC `reserve_ai_cost`** (0013; clon en USD de la `reserve_ai_usage` de la 0009, que sigue
    existiendo; security definer, solo service role): `pg_advisory_xact_lock` por usuario con la
    **misma clave** que la vieja (las peticiones paralelas del mismo usuario se serializan en el
    check, también entre función vieja y nueva durante el despliegue), `used` = misma definición que
    `get_month_cost` (reservas pendientes incluidas) → `'quota'` si `used >= p_limit_usd`; en vuelo
    = filas `pending` con `at` más reciente que `p_stale_minutes` (`RESERVATION_STALE_MINUTES = 10`,
    mayor que el wall clock) → `'concurrency'` si ya hay `p_max_inflight`; si pasa, inserta la fila
    `pending` con la estimación en `quota_usd` (y `quota_tokens = 0`) y devuelve `{ok, reason, used,
    id}` (jsonb, `used` en USD).
  - **Liquidación:** PATCH `usage_events?id=eq.<id>&pending=eq.true` (una sola liquidación por
    construcción: un segundo PATCH no casa ninguna fila) con tokens reales, `quota_usd`
    (`computeCostUsd`: `usage.cost` si viene; si no, tokens reales × precios de lista del catálogo),
    `cost_usd` (`usage.cost` tal cual, o null), `quota_tokens` (= tokens reales sin ponderar, in +
    out: dato informativo — nada lo suma ya salvo la `get_month_usage` vieja, que así sigue teniendo
    sentido si se revierte la función), `generation_id` y `pending=false`. Si el stream acaba **sin**
    `usage` pero se vio el id de generación, intento best-effort contra `GET
    /api/v1/generation?id=` de OpenRouter (1,5 s + 1 reintento a los 3 s; `parseGenerationStats`,
    contadores `native_*` primero). Si no hay nada, la reserva **se queda** (pending, estimación
    cobrada) y se loguea — es justo lo que cubre el caso de isolate matado, donde ni el lookup
    corre. Pasados 10 min deja de contar para la concurrencia, pero sigue contando para la cuota.
  - **Liberación:** si OpenRouter responde no-OK, o el `fetch` al upstream lanza, **se asume** que
    no ha facturado → la fila se liquida **a 0** (`quota_usd = 0`, `pending=false`). Riesgo residual en el caso del
    `fetch` que lanza: si la conexión se corta **después** de enviar la petición (p. ej. un reset
    durante una llamada larga no-stream), OpenRouter puede haber generado y cobrado igualmente, y
    ese consumo no queda medido. Se liquida en vez de borrarla para que el
    intento fallido quede auditable (fallos de upstream por usuario/modelo) y por el mismo camino
    de código que la liquidación normal.
  - **Columna `pending` con default `false`** a propósito: en la ventana migrar → redeploy, la
    función vieja sigue insertando filas finales y no deben contar como reservas en vuelo.
  - **Exceso máximo sobre la cuota:** una petición solo se admite con `used < limit` (y `used` ya
    incluye las reservas en vuelo), así que lo que se puede pasar un usuario de su presupuesto está
    acotado. Desde la 0013, además, la estimación **entera** tiene que caber en lo que queda (`used
    + estimación <= límite`, sin tolerancia — ver "Cuota por coste real"), así que el exceso solo
    puede venir de que la estimación se quede **corta** frente al coste real: estimación bytes/4
    que subestima la entrada real (texto CJK, sobre todo) o recargos sobre el precio de lista
    (tarifa punta ×2 de DeepSeek, contexto largo). Cota: **peticiones en vuelo (≤ `max_inflight`) ×
    error de estimación** de cada una, una vez por usuario y mes. Una reserva grande (8 MiB en
    `openai/gpt-5.6-sol` de la 0013 ≈ $8,5) ya no se admite con un presupuesto de $2 — es una estimación, no una
    tokenización; lo cobrado al liquidar es siempre el coste real.
  - **Efectos para el usuario:** una petición que falla a mitad de stream sin `usage` ni
    generación consultable le cuesta la estimación completa (entrada + `max_tokens`); 3 isolates
    matados seguidos le bloquean hasta 10 min por concurrencia; y **parar y reenviar** 3 veces
    seguidas puede dar 429 `too_many_concurrent_requests`: abortar en el cliente no cancela el
    upstream (la rama de medición del `tee()` sigue leyendo), así que la reserva sigue `pending`
    hasta que OpenRouter termina la respuesta (~1-2 min).
  - ⚠️ **Hueco conocido — seguimiento en el cliente (fuera de este cambio):** el selector de
    adjuntos acepta imágenes de hasta 10 MB (`PROFILE_FILE_MAX_BYTES` en `electron/main.ts`) y
    el chat reenvía las imágenes de toda la conversación en cada turno, así que con el tope de
    8 MiB del servidor una sola foto de ~6,3 MB (o dos fotos de móvil) dan un **413 permanente**
    en esa conversación, que el usuario ve como `HTTP 413 — {json}` crudo. `friendlyChatError`
    tampoco traduce `request_too_large`, `too_many_concurrent_requests`,
    `context_length_exceeded`, `upstream_error` ni `image_too_large` (solo
    `monthly_quota_exceeded` y la heurística de imágenes). Pendiente: limitar/reescalar las imágenes
    en el cliente para el preset `noteflow` y mapear esos códigos a mensajes i18n.
- **Cuota por coste real (migración 0013; desplegada el 2026-10-24 con `ai-proxy` v11):** la cuota mensual es un **presupuesto de coste real en USD por usuario**
  (`AI_MONTHLY_BUDGET_USD`, default **$2**; `parseMonthlyBudgetUsd`). Cada petición descuenta lo que
  OpenRouter cobró por ella (`usage.cost`), que **ya incluye** los tokens de razonamiento, los
  descuentos de caché y las tarifas punta — así el modo razonamiento queda contabilizado exacto. Un
  modelo caro simplemente gasta el presupuesto antes: no hay multiplicadores que mantener alineados
  con los precios.
  - **Por qué (decidido 2026-10-24):** la cuota anterior (0007: 3M **tokens ponderados** —
    `round((in+out) × multiplicador)` con ×1/×2/×6 por modelo) se desalineaba de los precios:
    Haiku a ×1 hacía perder dinero al agotarla y Kimi a ×6 daba ~33 mensajes al mes sin motivo. Neto
    por suscriptor tras IVA 21 % y Lemon Squeezy ≈ **€4,09/mes** (mensual) y ≈ **€3,11/mes**
    (anual); $2 de coste real (+ ~5,5 % de comisión de OpenRouter al comprar crédito) deja margen en
    los dos.
  - **Unidad en BD:** columna `usage_events.quota_usd` (estimación mientras `pending`, coste real al
    liquidar, 0 al liberar). Consumo del mes = `sum(coalesce(quota_usd, cost_usd, 0))` (RPC
    `get_month_cost` y la suma de `reserve_ai_cost`; desde la 0018 ambas suman además el gasto de
    autocompletado del mes, `ai_autocomplete_daily.cost_usd`): **sin backfill** — las filas anteriores a la
    0013 cuentan por su `cost_usd` (que se guarda desde la 0009), así que el gasto de este mes ya
    hecho cuenta; las reservas pendientes de la función vieja (sin `quota_usd` ni `cost_usd`)
    cuentan 0. `get_month_usage`/`reserve_ai_usage` y las columnas viejas **no se borran**.
  - **Alias de modelos retirados:** `replaced_by` en `ai_models` → el proxy reescribe la petición al
    sucesor (para el upstream, la reserva y el registro: la fila de `usage_events` lleva el id del
    sucesor). Cubre los **builds internos/QA de `main` anteriores al catálogo en BD (b74fad0)**,
    que traen el catálogo hardcodeado (`deepseek/deepseek-v4-pro` por defecto), y cualquier caché de
    catálogo antigua. Ojo: ninguna release pública lleva el plan gestionado anterior al catálogo en
    BD (el tag v2.0.0 es anterior a NoteFlow AI); esos builds siguen diciendo "2.0.0" pero son de
    `main`, así que esto es comodidad para QA, no un contrato con usuarios.
  - **Razonamiento:** controlado solo por el servidor — `ai_models.reasoning_effort` se inyecta como
    `reasoning: {effort}`; el del cliente se descarta. Hoy solo `openai/gpt-6.2-sol` (`low`; antes `gpt-5.6-sol`).
  - **`cost_index` (`GET /models`):** coste de un mensaje típico (mezcla `0,9 × price_in + 0,1 ×
    price_out`, ~90 % entrada en el chat agéntico) relativo al modelo `recommended` (o al primero),
    redondeado, mínimo 1 (`costIndexes`). Con el catálogo actual (0019): deepseek 1, luna 1, haiku 1,
    mimo 2, sol 14 (con el de la 0013: luna 2, sol 29). El cliente etiqueta "(≈N× quota)" desde 2. Ni `GET /models` ni `GET /usage`
    exponen USD, y la app nunca los muestra (aunque el usuario **puede** leer sus propias filas de
    `usage_events` —`cost_usd`/`quota_usd` incluidos— por la policy de lectura de la 0003: no son
    secretos; los precios de `ai_models` sí quedan solo en el servidor).
  - **Forma de `/usage` (unidades legacy):** `GET /usage` y las cabeceras `X-NoteFlow-Tokens-*`
    siguen devolviendo `{used, limit}` numéricos, pero en **unidades escaladas**
    (`legacyUsageUnits`): `limit = LEGACY_USAGE_UNITS = 3.000.000` y `used = round(usedUsd / limitUsd
    × 3.000.000)` — los builds internos/QA anteriores a b74fad0 pintan "X / 3M tokens" y su
    porcentaje sigue siendo exacto; la app actual solo usa el cociente. El 429
    `monthly_quota_exceeded` no cambia de código.
  - **Sin tolerancia sobre el presupuesto:** `reserve_ai_cost` rechaza con `'quota'` si `used >=
    límite` **o** si `used + estimación > límite` (espejo puro: `computeQuota(used, limit,
    estimate)`). Una petición solo entra si su estimación **entera** cabe en lo que queda, así que
    con poco saldo un modelo caro se bloquea antes que uno barato (una petición típica de
    `gpt-5.6-sol` a los precios de la 0013 reservaba ~8 % de los $2; una de deepseek, < 1 %): por eso el 429 —y su texto
    localizado en `chatErrors.quotaExceeded`— dice "agotada **o lo que queda no basta para esta
    petición** — prueba con un modelo más barato". El exceso sobre el presupuesto ya **solo** puede
    venir de que la estimación se quede corta frente al coste real (tarifa punta ×2 de DeepSeek,
    recargos de contexto largo, texto CJK que bytes/4 subestima…) y está acotado por **peticiones
    en vuelo (≤ `AI_MAX_INFLIGHT`) × error de estimación** de cada una.
  - **Despliegue (hecho el 2026-10-24; se documenta el orden por si hay que repetirlo), en este
    orden y seguido:** (1) aplicar
    `0013_ai_cost_quota.sql`; (2) **justo después** `supabase functions deploy ai-proxy`; (3)
    opcional `supabase secrets set AI_MONTHLY_BUDGET_USD=…` (sin ella, $2). La función **nueva** sin
    la migración respondería 500 a todo chat (llama a `reserve_ai_cost` y lee columnas nuevas). La
    **vieja** es compatible con el esquema nuevo, pero entre (1) y (2) sirve el catálogo nuevo **sin
    alias**: un build interno/QA anterior a b74fad0 con un modelo retirado (todos los suyos salvo
    luna) recibe 400 `model_not_allowed` desde que su caché de catálogo (60 s) recoge la tabla nueva
    hasta el redeploy. En esa ventana (o tras un rollback de `ai-proxy`) la función vieja cobra con
    `quota_multiplier`, que la 0013 siembra **realista** (= `cost_index`: deepseek 1, luna 2, haiku 1,
    mimo 2, sol 30) para que sol no salga a ×1. Después, publicar la app con el catálogo nuevo de
    respaldo.
- **Autocompletado en el editor — `POST .../ai-proxy/autocomplete` (migración 0018; **desplegado en
  producción el 2026-11-17**: migración aplicada, `ai-proxy` y `delete-account` desplegados; el
  cliente está en `.agents/context/ai.md`):** sugerencias de texto
  fantasma mientras se escribe, solo para quien tiene NoteFlow AI (mismo auth + entitlement
  `ai`/`bundle` que el chat: 401 / 403 `subscription_required`).
  - **Contrato:** `Authorization: Bearer <access token>`, body JSON `{ "before": string, "after"?:
    string, "title"?: string, "section"?: string, "sections"?: string[] }` (texto antes y después
    del cursor y, opcional, **de qué va la nota**: su título, el nombre de la sección que se está
    escribiendo y los nombres de las **otras** secciones; cualquier otro campo se ignora). **El servidor
    construye la petición entera** (`buildAutocompleteBody`): prompt de sistema
    (`AUTOCOMPLETE_SYSTEM_PROMPT`: continuar la línea de `<line>`, solo la continuación: **el resto de
    la frase o del ítem en curso, parando donde acaba y sin empezar otra** (hasta 2026-11-21 pedía
    "3 a 10 palabras" y las frases largas salían cortadas; **ese cambio de prompt y de `max_tokens`
    solo llega a producción redesplegando `ai-proxy`** —desplegado el 2026-11-21, v20—, y como el prompt vive en el servidor afecta
    también a los clientes antiguos: piden frases enteras pero siguen recortando a 12 palabras —en
    puntuación si pueden— y siguen pidiendo tras un punto, porque esas reglas son del cliente), en el idioma de `<line>` aunque el resto de la nota esté en otro, con 5 ejemplos; su
    **tercera línea** explica el bloque `<about>` — "`<about>`, when present, gives the title of the
    note, the section being written and the names of its other sections: use it to understand what
    the note is about and what is being referred to." —;
    **protocolo de marcador**: la
    respuesta debe empezar por `+` si termina la palabra que quedó a medias —va pegada, sin espacio—
    o por `_` si empieza palabra nueva, porque el modelo nunca manda un espacio inicial fiable. **El
    marcador lo interpreta y lo quita el cliente**, `cleanSuggestion`, ver `ai.md`; el proxy no toca
    el stream), mensaje de usuario (`buildAutocompleteUserMessage`):
    `<note>\n${before}<CURSOR/>${after}\n</note>\n<line>${line}</line>`, donde `line` es el `before`
    ya recortado desde su último salto de línea hasta el final (todo `before` si no tiene saltos;
    vacío si acaba en salto) — repetir la línea en curso es lo que mantiene al modelo en la palabra
    a medias y en el idioma de esa línea en notas con idiomas mezclados —; si el cliente mandó
    contexto de la nota, **delante** va `<about>\nTitle: …\nSection: …\nOther sections: a, b,
    c\n</about>\n` (solo las líneas con valor; sin datos el mensaje es **idéntico** al de un cliente
    antiguo) —, modelo, `max_tokens = 96`
    (`AUTOCOMPLETE_MAX_TOKENS`; 48 hasta 2026-11-21 — queda por encima del tope de 40 palabras del
    cliente para que una frase larga no la corten los tokens), `temperature 0.2`, `stream: true`, `usage: {include: true}` y
    **razonamiento desactivado** (`reasoning: {effort: 'none'}` — Haiku a veces razonaba, agotaba los
    tokens de salida y devolvía vacío). El cliente no elige nada de eso. Respuesta 200: el SSE de OpenRouter
    en passthrough (`chat.completion.chunk`, igual que `/chat/completions`), sin cabeceras
    `X-NoteFlow-Tokens-*`.
  - **Recorte en el servidor** (`parseAutocompleteRequest` → `trimAutocompleteContext`): `before` a
    sus **últimos 2.000** caracteres y `after` a sus **primeros 300** (sin partir un par
    sustituto); es lo que acota el coste de entrada mande lo que mande el cliente. Tope de body
    **32 KiB** (`AUTOCOMPLETE_MAX_BODY_BYTES`, por `Content-Length` y contando al leer) → 413
    `request_too_large`: el cliente debe recortar antes de enviar, no mandar la nota entera.
  - **Contexto de la nota — bloque `<about>` (`sanitizeAutocompleteAbout`; **desplegado en
    producción el 2026-11-18**, desde el commit `0a2d6ed`):** ampliación **compatible** del contrato. Los tres
    campos son opcionales y **un valor de tipo incorrecto se ignora, nunca es 400** (es una pista,
    no parte de lo que se continúa); `parseAutocompleteRequest` devuelve `about` solo si queda algo.
    Saneado de cada nombre: **una sola línea** (saltos, tabuladores, caracteres de control y rachas
    de espacios → un espacio; trim), sin caracteres de formato Unicode (`\p{Cf}`: ancho cero,
    marcas bidi) ni sustitutos sueltos, **sin `<` ni `>`** (un nombre no debe poder cerrar ni abrir las
    etiquetas del mensaje: `</about>`, `<note>`…), y recorte a `title` ≤ **200**, `section` ≤
    **120** y `sections` ≤ **30** nombres de ≤ **80** caracteres (sin partir un par sustituto). De
    `sections` se descartan los no-string, los vacíos, los duplicados (comparados ya saneados) y el
    propio `section`. **Medido contra la ruta real `/autocomplete` (producción, 2026-11-18, 13
    casos × 3, notas de 1.800-3.400 caracteres):** sin título/secciones **21/39** aciertos (título
    3/9, otras secciones 4/9, dato lejano 5/12); con título/secciones **31/39** (título 5/9, otras
    secciones 9/9, dato lejano 8/12), sin respuestas vacías. Coste medio medido: **$0,000123 →
    $0,000128** por sugerencia (~1.100 → ~1.160 tokens de entrada), es decir ~4.700 sugerencias al
    mes con el techo de $0,60. **Decisión: el contexto se queda en 1.500 caracteres** — probar 3.000
    con título/secciones dio 30/39 (por la ruta del chat) a $0,00016: mejora dentro del ruido por un
    25 % más de coste. Sin probar todavía en la app real. (Referencia previa, por la **ruta del
    chat** y no por `/autocomplete`: 18/39 → 27/38 — una petición de la segunda tanda falló por un
    error de red del proxy, HTTP 520 —, título 0/9 → 6/9, otras secciones 3/9 → 9/9.) El cliente no manda nombres de secciones ocultas a la IA (`ai.md`).
  - **Errores** (OpenAI-shaped, como el resto del proxy): 400 `invalid_request` (JSON inválido,
    `before` ausente / no string / solo espacios, `after` presente y no string — `null` cuenta como
    ausente) · 413 `request_too_large` · **429 `autocomplete_quota_exceeded`** (techo del
    autocompletado alcanzado) · **429 `monthly_quota_exceeded`** (presupuesto total agotado) · 500
    `quota_check_failed` (falló la RPC; p. ej. migración sin aplicar) / `not_configured` · upstream
    por `mapUpstreamError` (502 `upstream_error`, o 400 `context_length_exceeded`). Nunca 429
    `too_many_concurrent_requests`.
  - **Modelo:** env `AI_AUTOCOMPLETE_MODEL` (default `anthropic/claude-haiku-5.5`,
    `parseAutocompleteModel`). **No pasa por el catálogo del chat**: se usa aunque no esté `enabled`
    en `ai_models` y no le afecta `AI_ALLOWED_MODELS`. Coste (`autocompleteCharge`): `usage.cost` de
    OpenRouter; si no viene, tokens reales × el precio de lista de **su fila de `ai_models`**
    (`modelPricesFromRows`: cualquier fila con precios, habilitada o no; con la tabla ilegible, el
    catálogo de respaldo); sin fila, `AUTOCOMPLETE_FALLBACK_PRICE` (0,10 / 0,50 USD por 1M: el precio
    de lista de Haiku 5.5). Si se cambia el modelo por uno más caro, darle fila en `ai_models`
    (puede quedarse `enabled = false`).
  - **Techo del 30 %, no reserva:** el autocompletado puede gastar como máximo
    `AI_AUTOCOMPLETE_SHARE` (default `0.3`; rango (0, 1], un valor inválido → default;
    `parseAutocompleteShare`) del presupuesto mensual. El chat sigue pudiendo usar el 100 %, y el
    gasto de autocompletado **cuenta dentro del presupuesto total**: la 0018 redefine
    `get_month_cost` y `reserve_ai_cost` (misma firma) para sumar también
    `ai_autocomplete_daily.cost_usd` del mes. Decisión pura `decideAutocompleteQuota(used,
    autocompleteUsed, limit, share)`: `used >= limit` → `'quota'` (gana); `autocompleteUsed >= limit
    × share` → `'autocomplete_quota'`; si no `'ok'`. Con $2 y 30 % son $0,60 ≈ 10.000 sugerencias al
    mes a ~$0,00006 (coste real medido en producción el 2026-11-17 con el prompt de marcador:
    ~520-580 tokens de entrada por sugerencia, con contextos cortos). Con notas de 1.800-3.400
    caracteres, que llenan el contexto, la medición del 2026-11-18 da ~$0,000128 (~1.160 tokens de
    entrada, bloque `<about>` incluido): **~4.700 sugerencias al mes**.
  - **Tabla agregada, no una fila por sugerencia:** `public.ai_autocomplete_daily (user_id, day,
    requests, tokens_in, tokens_out, cost_usd; PK (user_id, day))` — **una fila por usuario y día
    UTC**, con RLS de solo lectura del propio usuario (como `usage_events`) y FK `on delete cascade`
    (por eso está en `USER_DATA_TABLES` de `delete-account`). Motivo: un usuario genera cientos de
    sugerencias al día y el plan gratis de Supabase da 500 MB; `usage_events` no recibe **ninguna**
    fila del autocompletado. La escribe la RPC `record_autocomplete_cost(p_user_id, p_tokens_in,
    p_tokens_out, p_cost_usd)` (upsert que suma; security definer, solo service role).
  - **Por qué sin reserva:** el chat reserva antes de reenviar porque una petición puede costar
    céntimos o dólares; aquí la más cara posible (contexto recortado + 96 tokens de salida) cuesta
    ≤ ~$0,00045 (lo fija un test, que hoy da **$0,00044**: ~3.965 tokens de entrada estimados; el
    peor caso es un `before` de 2.000 caracteres sin ningún salto de línea, que viaja dos veces — en
    `<note>` y en `<line>` —, más un bloque `<about>` con todos sus topes llenos, ~2.830 caracteres,
    que por sí solo añade ~$0,00014. Historia de la cota: ≤ ~$0,0002 al principio — cifra que aún
    cita el comentario de la migración 0018 —, ≤ ~$0,0003 al repetir la línea, ≤ ~$0,00045 con
    `<about>`; `max_tokens` 48 → 96 añadió ~$0,000024). **La cota vale para texto
    latino y no es estricta para CJK:** el recorte es por caracteres (UTF-16) y un carácter CJK
    son más tokens que uno latino, así que un contexto lleno de CJK puede pasarla — y eso incluye el bloque `<about>`: sus topes
    también son por caracteres, así que un título y unos nombres de sección en CJK suman más tokens
    que los ~2.830 caracteres latinos del test. Basta una **lectura previa** — RPC `get_autocomplete_budget(p_user_id)`
    → jsonb `{used, autocomplete_used}` en USD, sin lock ni fila `pending` — y sumar el coste real al
    terminar. Así ninguna sugerencia ocupa hueco de `AI_MAX_INFLIGHT`, ni toma el advisory lock del
    usuario (teclear no serializa ni retrasa el chat), y cada petición es una lectura + un upsert.
    **Exceso posible:** las peticiones en vuelo cuando se alcanza el techo × ≤ $0,00045; sobre el
    techo del 30 % ese exceso sale del presupuesto del chat, no del operador.
  - **Medición:** `tee()` + `createSseUsageScanner` como el chat; al acabar el stream,
    `record_autocomplete_cost`. **Abortar en el cliente** (lo habitual: el usuario sigue tecleando)
    no cancela el upstream, así que la sugerencia se genera entera (≤ 96 tokens) y **se cobra**. Si
    el stream acaba sin `usage`, se registra una **estimación** (entrada ≈ bytes del body / 4,
    salida = los 96 tokens, a precio de lista; sin consulta a `/generation`). Si el upstream falla
    antes de generar (fetch que lanza, respuesta no-OK, sin stream) **no se registra nada**. Un
    fallo de la RPC al registrar solo se loguea (esa sugerencia queda sin medir).
  - **`GET /usage`:** añade `autocomplete: {used, limit}` en las mismas unidades legacy
    (`autocompleteUsageUnits`): `limit = round(share × 3.000.000)` (900.000 al 30 %) y `used`
    escalado como el total (`gasto de autocompletado / presupuesto × 3.000.000`), así que
    `used / limit` es la fracción del techo gastada y `used` es comparable con el `used` de arriba
    (es parte de él). Si `get_autocomplete_budget` falla (migración sin aplicar), `/usage` cae a
    `get_month_cost` y responde el `{used, limit}` de siempre **sin** el campo: el cliente debe
    tratarlo como opcional.
  - **Despliegue (hecho el 2026-11-17 en producción, el único proyecto Supabase; el prompt de
    marcador actual está desplegado). Orden seguido, que vale para un proyecto nuevo:** (1) aplicar `0018_ai_autocomplete.sql` — sola **no
    rompe** el proxy desplegado: `get_month_cost` y `reserve_ai_cost` conservan firma y forma del
    resultado (lo fija `tests/supabase/ai-autocomplete.test.ts`) y con la tabla vacía devuelven lo
    mismo; (2) `supabase functions deploy ai-proxy`; (3) `supabase functions deploy delete-account`
    (borra también `ai_autocomplete_daily`; **desplegada antes que la migración respondería 500
    `delete_failed`**); (4) opcional `supabase secrets set AI_AUTOCOMPLETE_MODEL=… AI_AUTOCOMPLETE_SHARE=…`.
    La función nueva sin la migración: 500 `quota_check_failed` en `/autocomplete`; chat y `/usage`
    siguen funcionando.
  - **Verificado contra la ruta real (producción, 2026-11-17):**
    - `reasoning: {effort: 'none'}` desactiva de verdad el razonamiento de Haiku en OpenRouter:
      `reasoning_tokens` = 0 en todas las peticiones (~250).
    - Las peticiones **abortadas por el cliente** sí se registran en `ai_autocomplete_daily`
      (3 de 3).
    - `GET /usage` devuelve el campo `autocomplete`; el chat sigue funcionando.
    - **Coste real:** ~$0,00006 por sugerencia (~520-580 tokens de entrada) con el prompt de
      marcador y contextos cortos; el 2026-11-18, con `<about>` y notas de 1.800-3.400 caracteres,
      ~$0,000128 (~1.160 tokens de entrada).
    - **Calidad:** 66 de 69 respuestas limpias en casos difíciles (mitad de palabra ES/EN, idiomas
      mezclados, listas). **Fallo residual conocido:** "presu" → `+uesto` en ~1 de cada 3 (desliz
      del modelo, se come una letra; sin solución en el prompt).
    - **Sin probar:** el borrado de cuenta con la tabla nueva (`delete-account` desplegada, flujo
      no ejercitado). Lo probado y lo pendiente en la app está en `.agents/context/ai/autocomplete.md` § Autocompletado.
- **Endpoint `GET .../ai-proxy/usage`:** devuelve `{used, limit}` en **unidades legacy** (ver "Cuota
  por coste real": solo el cociente significa algo) tras resolver el token a `user_id`, **sin gate
  de entitlement** (ver el consumo es inocuo y sigue siendo útil tras caducar la suscripción).
  Desde la 0018 añade `autocomplete: {used, limit}` (ver "Autocompletado en el editor"). Lo
  consume el IPC `ai:llm-usage` (main pide un access token fresco; devuelve `null` ante cualquier
  fallo — la UI solo oculta la barra) que alimenta la barra de consumo de la **sección NoteFlow AI**
  de `LlmConfigView`, que desde esta versión muestra un **porcentaje** ("N% of this month’s AI
  allowance used").
- **Upstream OpenRouter:** una key, cientos de modelos, cambiar el catálogo sin tocar infra
  (sobrecoste ~5%, asumido). Catálogo curado de la 0013 (todos tool-calling **y con visión**;
  precios de lista USD/1M entrada/salida del 2026-10-24), en orden:
  `deepseek/deepseek-v4.1-flash-1017` (0,15/0,60, **recomendado** y por defecto; tarifa punta ×2
  entre semana 01-04 y 06-10 UTC — se guarda el precio base, el cobro real lo da `usage.cost`),
  `openai/gpt-5.6-luna` (0,20/1,20), `anthropic/claude-haiku-5.5` (0,10/0,50),
  `xiaomi/mimo-v2.6-pro` (0,435/0,87) y `openai/gpt-5.6-sol` (4/20, `reasoning_effort: low` — el
  más listo y el más caro). **Retirados con sucesor** (`enabled = false` + `replaced_by`):
  `deepseek/deepseek-v4-pro` y `deepseek/deepseek-v4-flash` → `deepseek-v4.1-flash-1017`;
  `xiaomi/mimo-v2.5-pro` → `mimo-v2.6-pro`; `anthropic/claude-haiku-4.5` → `claude-haiku-5.5`;
  `x-ai/grok-4.5` (a $2/$6 daba ~50-75 mensajes al mes) y `moonshotai/kimi-k3` → `gpt-5.6-sol`.
  **Catálogo vivo desde la 0019 (aplicada el 2026-12-02, solo datos):** el mismo con
  `openai/gpt-6-luna` (0,10/0,50) en lugar de `gpt-5.6-luna` y `openai/gpt-6.2-sol` (2/10, `low`)
  en lugar de `gpt-5.6-sol` (precios del 2026-12-02); los dos 5.6 quedan retirados con su sucesor 6.x,
  y grok/kimi llegan a `gpt-6.2-sol` por la cadena (`→ gpt-5.6-sol → gpt-6.2-sol`). El
  **orden importa**: el primero es el modelo por defecto de facto (`suggestedModels[0]`). El de la
  0013 (no el de la 0019) es el catálogo de los dos respaldos (`FALLBACK_MODEL_CATALOG` + `FALLBACK_MODEL_ALIASES` en
  `ai-proxy/logic.ts`; `NOTEFLOW_AI_MODELS` + `NOTEFLOW_AI_MODEL_META` en `presets.ts`), que el test
  `tests/supabase/ai-catalog-mirror.test.ts` mantiene idénticos (el `costIndex` del cliente = el
  `cost_index` que el proxy calcula para el mismo catálogo); el catálogo **vivo** es la tabla (ver
  "Catálogo de modelos en BD"), y los modelos que se añadan ahí no se copian a ningún sitio. La
  visión por-modelo la refina `providerCapabilities(preset, activeModel)` para el preset `noteflow`
  (con el `images` del catálogo efectivo). **Añadir** un modelo no tiene orden de despliegue:
  insertar la fila basta (los builds internos/QA anteriores a b74fad0, con el catálogo
  hardcodeado, no lo verán). **Retirar** uno con `replaced_by` **no** abre ventana de 400: el
  proxy reescribe al sucesor tanto para esos builds como para esta versión antes de su siguiente
  refresco del catálogo. Sin `replaced_by` (o con un sucesor que no se sirve) vuelve la ventana de
  400 `model_not_allowed`: (a) en los builds anteriores a b74fad0, siempre; (b) en esta versión,
  hasta el siguiente refresco del catálogo — el primer 400 en el chat lo fuerza (`friendlyChatError`
  → `refreshManagedCatalog(true)`), así que falla **un mensaje** y el siguiente sale con el primer
  modelo del catálogo (fallback en memoria). Por eso: retirar siempre **con sucesor**.
- **El catálogo rota** (entran y salen modelos), así que el modelo guardado por el usuario puede
  quedar obsoleto. Dos defensas: en el **servidor**, el alias `replaced_by` (arriba); en el
  **cliente**, `effectiveModel()` (`electron/ai/llm/index.ts`): en los presets con catálogo curado
  (los que tienen `modelMeta` — hoy solo `noteflow`), si el modelo guardado no está en
  `suggestedModels` (= catálogo efectivo: el cacheado del proxy o el de respaldo) se usa
  `suggestedModels[0]` (el recomendado), solo en memoria (el guardado no se reescribe). El cliente
  **no** recibe los alias (`GET /models` no los incluye), así que cae al recomendado aunque el
  sucesor sea otro (p. ej. quien tenía `kimi-k3` pasa a `deepseek-v4.1-flash` en esta versión, y a
  `gpt-5.6-sol` vía alias en un build anterior a b74fad0; con la 0019, quien tenía `gpt-5.6-sol` o
  `gpt-5.6-luna` elegido también pasa a deepseek, no a su 6.x — aceptado por el propietario; seguir
  `replaced_by` en el cliente sería un cambio de app pendiente de decidir). En los presets BYO el
  modelo es libre y **no** se toca.
- **Cliente:** preset `noteflow` **primero** en `presets.ts` (`impl: 'openai'`, `baseUrl` =
  `AI_PROXY_URL` de `cloudConfig.ts`, `needsKey: false`, `editableBaseUrl: false`).
  ⚠️ `presetOf()` con id desconocido cae **explícitamente en `anthropic`** (ya no en `PRESETS[0]`)
  y `DEFAULT_LLM_CONFIG.active` sigue siendo `'anthropic'` — usuarios existentes no cambian.
  La credencial es un **access token fresco** por request: `resolveConfigAsync()` en
  `llm/index.ts` (llama a `account.getAccessToken()`; lanza error accionable sin sesión) — main
  la usa en chat/list-models/test/profile-generate; `resolveConfig` síncrona queda para el resto.
  `toPublic().configured` para este preset exige sesión + (entitlement `ai` **o entitlements aún
  desconocidas** — `isManagedAiUsable`; el proxy decide con su 403), y `notConfiguredMessage()` da el
  motivo exacto ("sign in" vs "requires subscription").
  **Endpoint fijado:** la credencial de este preset es el access token de Supabase, así que un
  preset con `editableBaseUrl: false` **ignora** cualquier `byPreset.<id>.baseUrl` guardado
  (`effectiveBaseUrl` devuelve siempre `preset.baseUrl`) y `ai:llm-set-config` no persiste un
  `baseUrl` para él (`acceptsBaseUrl`); si no, el token podría acabar en otro host.
  **Errores del proxy en el chat:** con el preset `noteflow` activo, `friendlyChatError` (main)
  traduce un 401 del proxy a "vuelve a iniciar sesión" (e invalida el access token en memoria) y un
  403 a "suscripción inactiva" (y lanza un `refreshEntitlements()` fire-and-forget); el 429 de cuota
  sigue igual. Si ni siquiera hay token, `resolveConfigAsync` (vía `getAccessTokenResult`) dice el
  motivo real: sin sesión → "sign in", `network` → sin conexión, `locked` → llavero bloqueado,
  `server` → servicio no disponible (`managedTokenFailureMessage`). Clasificación pura en
  `electron/ai/llm/managedErrors.ts`; textos en `electron/i18n.ts` (`chatErrors`, EN/ES; main pasa
  `mainMessages().chatErrors` a `resolveConfigAsync`). Con un proveedor BYO un 401/403 conserva su
  texto crudo (es una API key mala).
  Capabilities: imágenes **según el modelo activo** (`modelMeta`; los text-only las desactivan);
  PDF no (anthropic-only).
- **UI:** `LlmConfigView` presenta las fuentes del asistente como **una lista con tres filas con
  radio** (**NoteFlow AI** con su etiqueta de precio, **Your API key** "Free", **Local model** "Free"),
  con un resumen honesto junto al título ("Not set up" si el proveedor activo no puede responder: una
  instalación nueva, Anthropic sin clave, no lleva la pastilla "In use"); la fila elegida se despliega
  con su formulario. El preset **NoteFlow AI no aparece en ningún `<select>`** (se filtra por id).
  Su formulario: cuota mensual + modelo + conexión, y el pie "Use NoteFlow AI" (`setLlmConfig({ active:
  'noteflow' })`) **solo con entitlement `ai`** (o plan sin verificar); sin sesión o sin entitlement,
  la fila muestra "Plan" con el precio y "View plan", que abre el **detalle del plan** (`PlanDetail`,
  ver "Bloque de planes"), con el inicio de sesión dentro. Si la suscripción caduca teniéndolo activo, main lo devuelve solo a
  BYO en cuanto lo confirma un fetch fresco de entitlements (ver "Auto-activación…" → "Al confirmar
  la pérdida"); hasta entonces el chat ve el 403 del proxy con su motivo. Detalle del selector, del estado de vista `view` y de cómo se editan
  los campos de un proveedor antes de activarlo (parámetro `preset` de `ai:llm-*`): `.agents/context/ai.md` § LLM.
  **Reactividad de la config LLM en el renderer:** el store `aiChatStore` (`llmConfig`/`presets`/
  `models`) se recarga con `loadConfig()` ante `onAccountStatusChanged` (y `onAiLlmPresetsChanged`)
  a nivel de **ventana**, no de panel: `App.tsx` (ventana principal, salvo sticky) y
  `AiChatWindowApp.tsx` (ventana de chat separada). Así el chat del sidebar del editor / Cerebro y el
  de la ventana separada reflejan al momento el cambio de `active` que main hace al cerrar sesión,
  suscribirse o restaurar (antes solo lo veía `LlmConfigView`, que además conserva su propio
  `onAccountStatusChanged` para el estado de cuenta). Si el `active` recargado difiere del anterior,
  `loadConfig` vacía `models` (eran del proveedor anterior), igual que `setLlmConfig`.
- **Bloque de planes (`src/components/Settings/PlanOffers.tsx` + `planOffersShared.ts`; rediseño
  2026-11-15):** principio de producto — a quien acaba de instalar no se le "planta" un precio: las
  opciones (también las gratis) se comparan al mismo nivel, primero el **valor** y después **un solo
  precio**; a quien ya paga no se le pone el precio de una mejora delante sin que lo pida. Precios
  siempre visibles (nunca escondidos), pero secundarios. Reglas de visibilidad en
  `src/lib/subscriptionPlans.ts` — `productOffer(account, 'ai'|'cloud')` da una sola respuesta por
  producto para todas las superficies: `'unknown'` (plan sin verificar → `PlanUnknownNotice`, ninguna
  oferta), `'owned'`, `'upgrade'` (tiene el otro en una suscripción mejorable → solo el cambio a
  Bundle) o `'checkout'` (suscripción nueva). El Bundle como checkout solo con **ambas** ausentes
  (`isPlanOffered(…, 'bundle')`). Piezas:
  1. **Etiquetas de precio** (`useOfferTag` + `PlanTag`) en las cards que comparan rutas: "€3.99/month"
     (checkout), "In your plan" (owned), "Add to your plan" (upgrade, sin precio), nada si el plan es
     desconocido o la build no tiene Supabase. Las rutas gratis llevan "Free".
  2. **`PlanDetail`** (detalle de Cloud en Ajustes → Sync, de NoteFlow AI en Ajustes → IA y en el
     panel del Cerebro): a la izquierda "What's included" (`t.settings.planBenefits[product]` + qué pasa
     si cancelas, `keepOnCancel`); a la derecha **una** caja de plan con el precio mensual grande y
     debajo el anual con su ahorro calculado ("o 39,99 €/año · ahorra un 16 %"; sin interruptor de
     periodo: se elige en el checkout, ver "Precios"), y la llamada a la acción: **sin sesión, el
     inicio de sesión inline** (`SignInInline`, el mismo componente email → código que usa Ajustes →
     Cuenta; nadie sale de la pantalla para iniciar sesión); con sesión, "Continue to payment" →
     `account:open-checkout` del producto elegido (main añade el `user_id`; el userId **no cruza al
     renderer**; abre la URL del producto, ver "Precios"); sin URL en la build, "Coming soon". Al pie,
     "You pick monthly or yearly on the payment page" y "VAT included · you pay on a secure page (Lemon
     Squeezy) · cancel anytime". El **Bundle** no es una card:
     una línea discreta al pie ("Also interested in AI? NoteFlow Bundle brings Cloud and AI together for
     €7.99/month" + "Choose the Bundle", que cambia la caja al Bundle; y de vuelta "Choose … only"). Con
     `productOffer === 'upgrade'` la caja es `BundleUpgradeOffer` desplegado. La elección de Bundle se
     puede controlar desde el padre (`bundle`/`onBundleChange`) para que sobreviva al remontaje cuando
     el usuario inicia sesión desde la propia caja (`CloudPanel` cambia de rama). Columnas con
     `flex-wrap` + `flex-basis` y `min-w-0` (no `min-width` ni breakpoints de viewport): en el panel
     del Cerebro (estrecho, redimensionable hasta el 25 % de la ventana) se apilan y encogen sin
     desbordar. Quien tiene un plan no mejorable y abre el detalle del otro producto ve, bajo el
     precio, "Billed as a separate subscription" (`standaloneNote`, igual que en Cuenta).
  3. **Ajustes → Cuenta** (`AccountPanel`; la sección se llamaba "Subscription"/"Suscripción", el id
     interno sigue siendo `account`): arriba la tarjeta **"Your plan: …"** — *Free* con badge "Current
     plan", lo que incluye gratis y, sin sesión, "You don't need an account for any of this"; o el plan
     de pago (`activePlan`) con badge Active y "Manage subscription"; o `PlanUnknownNotice` si es
     desconocido. Con plan Free, **"Optional upgrades"** como **filas compactas** (Cloud, AI, Bundle con
     "saves €1.99/month vs. buying them separately"), cada una con su precio pequeño y "View", que navega
     al detalle (`SettingsNavigate` con `SettingsIntent { offer }`: Cloud y Bundle → Ajustes → Sync con
     el detalle de Cloud abierto, el Bundle ya elegido; AI → Ajustes → IA con el detalle de NoteFlow AI).
     Con **un** plan (AI o Cloud), ninguna tarjeta de precio: una fila plegada "Add <el otro> to your
     plan" (`BundleUpgradeOffer` o, si la suscripción no se puede cambiar, el producto suelto). Con los
     dos, nada. Sin sesión, al pie "Already have a subscription?" + `SignInInline`.
  4. **`BundleUpgradeOffer`**: ver `.agents/context/monetization/account.md` § 2 "Pasar al Bundle".
  Si `!account.configured` (build sin Supabase) no se anuncia ningún precio (las etiquetas
  desaparecen y el detalle dice "not available"). Desde el panel del Cerebro ya no hace falta navegar
  a Cuenta (el inicio de sesión va inline); el evento `noteflow:open-account` del `TitleBar` queda
  disponible pero sin emisor.
- **Auto-activación al suscribirse / al iniciar sesión:** la app enciende **sola** lo que el
  usuario tiene pagado — Cloud con la entitlement `cloud`, el asistente gestionado
  (`settings.aiLlm.active = 'noteflow'`) con la `ai`; bundle = ambas — en **dos momentos**, y la
  **apaga sola cuando confirma que la entitlement se perdió** (punto 3):
  1. **Al iniciar sesión** (transición real signed-out→signed-in **dentro del proceso**, p. ej.
     `verifyOtp`): lo decide `planAccountTransition` (`accountTransition.ts`) — primer login, dispositivo
     nuevo o vuelta de la misma cuenta, da igual; ver `.agents/context/cloud/overview.md` § 4 "Cerrar sesión" → "Al iniciar sesión".
     Una sesión **restaurada del disco al arrancar no es un login** (`lastAccountSnapshot` se siembra
     con ella), así que a quien apagó Cloud no se le vuelve a encender en cada arranque.
  2. **Al comprar con la sesión ya iniciada:** `electron/main.ts` (`handleAccountStatusChanged`, junto
     a `account.onStatusChanged`) detecta la transición real `false→true` de **cada** entitlement
     **dentro de la misma sesión de cuenta del proceso en curso** y activa esa superficie: `ai` →
     `aiLlm.active = 'noteflow'` (si no lo era ya); `cloud` → Cloud por el mismo camino que la
     activación por login (`applyAccountTransition` con `enableCloud`: `enableCloudSync` +
     `startCloudAutoSync` + `runCloudSyncCycle` + `emitCloudStatusChanged`, si no estaba ya activo).
     Todo se escribe **antes** de emitir `account:status-changed`, para que el renderer recargue ya con
     el estado final.
  **Matiz importante (punto 2):** para no forzar el cambio en cada arranque de un usuario ya suscrito,
  se fija una **baseline por identidad** (`entitlementBaseline` = `{identity, ai, cloud}`, identity =
  el email de la sesión o `null` en signed-out; lógica pura `stepEntitlementBaseline` en
  `accountTransition.ts`, testeada, que devuelve `activate: {ai, cloud}`) en la PRIMERA observación
  **fresca** de cada identidad (primer fetch OK tras el boot con sesión persistida, o tras `verifyOtp`)
  sin disparar nada. Las entitlements desconocidas y las restauradas de la **cache en disco**
  (`account.entitlementsCache`, ver `.agents/context/monetization/account.md` § 2; `account.areEntitlementsFromCache()`) **no** son
  observaciones frescas: ni fijan ni mueven la baseline, así que ni desconocida→`true` ni
  cacheada-`false`→`true` cuentan como transición. Solo una transición posterior **para la misma
  identidad** en el mismo proceso (p. ej. pagar en el navegador → volver → "Refresh" en Ajustes
  → Cuenta) activa la superficie. **La identidad se re-arma en cada cambio de `signedIn`/email**
  — necesario porque la UI permite sign-out + sign-in sin reiniciar la app: sin este reset, una cuenta
  B que YA tenía la entitlement antes de este proceso (y se loguea después de que la cuenta A, sin
  entitlement, cierre sesión) heredaría la baseline `false` de A y se activaría por este camino al
  reflejar por primera vez su propia entitlement `true` (en un login, la activación es cosa del punto
  1, no de la baseline). Activar Cloud pausa GitHub Sync (exclusión mutua, ver `.agents/context/cloud/overview.md` § 4 "Settings UI" →
  "Exclusión mutua"); el desbloqueo de claves lo resuelve el flujo normal (`runCloudSyncCycle`: auto-unlock
  managed; e2ee → formulario de passphrase; sin claves aún → setup en la tarjeta Cloud). Si las notas
  en disco vienen de **otra** cuenta, la activación pasa por la puerta de origen y el ciclo no sube ni
  baja nada hasta que el usuario elige (`.agents/context/cloud/overview.md` § 4 "Sync engine" → "Origen del dir de notas — la puerta de
  Cloud").
  3. **Al confirmar la pérdida (decisión 2026-11, antes "nunca apaga nada"):** cuando una observación
     **fresca** (`entitlementsKnown && !account.areEntitlementsFromCache()`: respuesta del servidor en
     este proceso) dice que falta una entitlement y su superficie está encendida, se apaga **igual
     que en el sign-out**: `cloud` → `disableCloud` de `applyAccountTransition` (`disableCloudSync` +
     `stopCloudAutoSync` + `emitCloudStatusChanged`; **no** `resetKeys` — misma cuenta — y el journal
     / `cloud-sync-state.json` / `lastSync` / `pullSeq` se conservan, así que al reactivar se drena lo
     pendiente; libera la exclusión mutua, GitHub Sync se reanuda en su tick si estaba conectado, con
     `markNeedsFullReconcile`); `ai` con `aiLlm.active === 'noteflow'` → `byoFallbackProvider()`
     (`lastByoProvider`, si no `'anthropic'`). Solo la superficie cuya entitlement falta (bundle =
     ambas). Es una comprobación de **estado**, no de flanco: cubre la caducidad dentro del proceso
     (Refresh en Ajustes → Cuenta, o el refresh que lanza un 403 de RLS de Cloud o del proxy de
     IA) y la ocurrida **con la app cerrada** (arranque con Cloud/AI encendidos y el primer fetch ya
     dice `false`), y es idempotente (ya apagado → nada). Entitlements **desconocidas o de la cache
     nunca apagan nada** (un fetch fallido conserva la última respuesta; `account.ts` nunca convierte
     un fallo en "sin entitlements"). Se escribe **antes** del broadcast `account:status-changed`.
     La baseline queda en `false`, así que volver a suscribirse en el mismo proceso reactiva por el
     punto 2. Consecuencia asumida: con Cloud apagado el panel ya no ofrece "Sync now" de la nube
     (ver `.agents/context/cloud/overview.md` § 4 "Gating"); las notas siguen en local.
  Lógica pura: `planEntitlementSurfaces` (`accountTransition.ts`, testeada en
  `tests/electron/accountTransition.test.ts`) compone `stepEntitlementBaseline` (encendido, punto 2)
  con la regla de pérdida (punto 3) y devuelve `{next, enableCloud, disableCloud, setAiProvider}`;
  `handleAccountStatusChanged` la fusiona con el plan de `planAccountTransition` (sign-in/sign-out) —
  nunca chocan: encender exige la entitlement `true` y apagar `false` en la misma observación.
- **Al cerrar sesión, el asistente vuelve a BYO/local:** sin sesión el preset `noteflow` está roto
  (el proxy responde 401), así que el sign-out revierte `settings.aiLlm.active` al **último
  proveedor NO-`noteflow`** que el usuario tuviera activo — persistido en
  `settings.aiLlm.lastByoProvider` por `withActiveProvider()` (`ai/llm/index.ts`) en los DOS sitios
  que activan el plan gestionado (las activaciones automáticas de `main.ts` y el `ai:llm-set-config` de la UI) —
  o a `DEFAULT_LLM_CONFIG.active` (`'anthropic'`) si no hay tal dato (`byoFallbackProvider()`). Las
  keys BYO no se tocan (viven en `byPreset`), así que volver es inmediato. Al volver a iniciar
  sesión (esa u otra cuenta), si tiene la entitlement `ai` se activa `noteflow` automáticamente (ver
  arriba, punto 1, y `.agents/context/cloud/overview.md` § 4 "Cerrar sesión" → "Al iniciar sesión").
  El mismo dato llega al renderer como `LlmConfigPublic.lastByoProvider` (solo si es un preset
  conocido no gestionado): con NoteFlow AI activo, las cards "Your API key" / "Local model" de
  Ajustes → IA (`LlmConfigView.tsx`, `byoFor`) preseleccionan ese proveedor si pertenece a la card
  (p. ej. DeepSeek con su key guardada en "Your API key") y si no caen a la de la card (`'anthropic'`
  / `'ollama'`).
- **Cuota ponderada (0007) desplegada** en su día con el endpoint `/usage`; la **sustituye** la cuota
  por coste de la 0013 (arriba).
- **Catálogo en BD (0012) + cuota por coste (0013) desplegados (2026-10-24):** migraciones 0012 +
  0013 aplicadas y `ai-proxy` v11 desplegado (código idéntico al repo, verificado 2026-10-25 con
  `supabase migration list` / `functions download`). Sin el secreto `AI_MONTHLY_BUDGET_USD`, así
  que rige el default de **$2**/usuario/mes.
- **Endurecimiento desplegado (2026-10-21):** migraciones 0009 + 0010 + 0011 aplicadas,
  `ai-proxy` v9 y `billing-webhook` v6 desplegados (código idéntico al repo, verificado), permisos
  de las RPC nuevas comprobados. El webhook de **live** de LS escucha además
  `subscription_payment_refunded` y `subscription_plan_changed` (9 eventos, 2026-10-21).
  **Pendiente del operador:** adoptar la revisión manual de
  `expire_stale_subscriptions` (README `.agents/context/monetization.md` § 5, paso 6 — `pg_cron` solo si se aceptan sus falsos
  positivos).
  `AI_MAX_INFLIGHT` es opcional; `LEMONSQUEEZY_ALLOW_TEST_MODE` **no** se pone en producción.
- **Billing en live mode (hecho 2026-10-19):** productos copiados de test a live con "Copy to Live
  Mode" (los variant IDs **cambian** entre modos). IDs de variante:

  | Producto | Live mensual / anual | Test mensual / anual |
  |---|---|---|
  | `ai` (LS: "NoteFlow IA") | 2268405 / 2268404 | 1892927 / 1892907 |
  | `cloud` | 2268416 / 2268417 | 1901112 / 1901138 |
  | `bundle` | 2268409 / 2268410 | 1901146 / 1901150 |

  Cada producto tiene además una variante `Default` en estado `pending` que no se vende y no va en
  el map. `LEMONSQUEEZY_VARIANT_MAP` lleva **solo los IDs de live**. Test y live comparten
  signing secret, así que el map es el **único filtro** entre ambos modos. Si incluyera los de
  test, cualquiera podría completar el checkout de test con la tarjeta de prueba de LS y obtener
  una entitlement real gratis: las URLs de test están en el historial público de
  `electron/cloudConfig.ts` en GitHub, aunque ninguna release publicada las llevó. Los eventos de
  test que sigan llegando se ignoran (200 `{ignored: unknown variant}`, verificado reenviando una
  entrega de test).
  - **Filas de test huérfanas:** el acceso se concede por `status='active'` sin mirar `renews_at`
    (`computeEntitlements`, el check de `ai-proxy`, la RLS de `files`). Como sus eventos ya se
    ignoran, una fila de test `active` **nunca expira sola**. El webhook no guarda `test_mode`:
    se identifican por `provider_ref` o porque se crearon antes del 2026-10-19. Al hacer el
    cambio solo había dos filas, ambas del operador: `ai` 2332140 (ya `expired`) y bundle
    `provider_ref=2370478`, que se **expiró** el 2026-10-19.
  - **Cuenta del operador (comp, DESACTIVADA desde 2026-11-11):** fila `provider='manual'`,
    `provider_ref='operator-comp'`, `product='bundle'`, `renews_at=null`, insertada a mano por SQL.
    Mientras estuvo `active` dio AI + Cloud sin pagar. Desde el 2026-11-11 está en
    `status='expired'` (no se borró): el operador paga como un usuario normal, con su suscripción
    de Lemon Squeezy. El webhook nunca toca filas `manual` (otro `provider`) y la reconciliación
    tampoco. **Patrón para regalar acceso:** una fila `manual` por usuario; para reactivar la del
    operador basta con
    `update public.subscriptions set status='active' where provider='manual' and provider_ref='operator-comp';`.
    El acceso solo depende de esa fila: no hay ninguna lista de emails ni excepción en el código.
  - **Volver a probar en test:** añadir sus IDs al map reabre el agujero. Hay que mantener esa
    ventana lo más corta posible y, al retirar los IDs, expirar o borrar las filas que se hayan
    creado durante ella (si no, quedan activas para siempre).

  El webhook de live apunta al mismo endpoint, con los
  **mismo signing secret** que el de test y 9 eventos: los 7 `subscription_*` de estado más
  `subscription_payment_refunded` y `subscription_plan_changed` (añadidos 2026-10-21; el de test
  sigue con los 7). Las URLs de
  checkout (`cloudConfig.ts`) son `/checkout/buy/<slug>` de la **variante Monthly** de cada
  producto, no el slug del producto. **Precios con IVA incluido** (decidido 2026-10-19): la store
  tiene activado "tax-inclusive pricing", así que el cliente paga exactamente la cifra publicada
  y el neto baja según el IVA del país. La web (`/pricing`, `/terms`) lo indica (LSSI art.
  10.1.f); en la app lo dice la nota de la caja de plan (`t.settings.plans.paymentNote`, "VAT
  included · …", `PlanOffers.tsx`). Ver `supabase/README.md` §§ 5-6 para repetir el proceso en
  otro proyecto.
- **Privacidad (documentar en UI/landing):** el índice RAG sigue siendo 100% local; lo que viaja
  al proxy es lo mismo que viajaría a cualquier proveedor con key propia (pregunta + chunks
  recuperados). Las secciones `aiHidden` y las notas cifradas ya quedan fuera del índice y por
  tanto nunca salen. La IA gestionada NO pasa por la nube de notas (subsistemas independientes).

### Coste en el peor caso (IA gestionada) — decidido: cuota por coste real

Hasta la 0013 la cuota eran 3M **tokens ponderados** y el análisis (precios de OpenRouter del
2026-10-20) mostró que el coste de agotarla dependía por completo del modelo: con la mezcla agéntica
típica (90 % entrada / 10 % salida) iba de ~$0,3 (deepseek-v4-flash) a ~$4,4 (claude-haiku-4.5 a ×1)
o ~$7,6 (grok-4.5 con contexto largo), y en el peor caso (100 % salida) Haiku llegaba a ~$15,8 —
por encima del neto de cualquier plan.

**Decisión (2026-10-24):** la cuota pasa a ser un **presupuesto de coste real** de **$2/usuario/mes**
(`AI_MONTHLY_BUDGET_USD`, ver § 3 "Cuota por coste real"), medido con el `usage.cost` de OpenRouter.
El coste por usuario queda acotado por construcción, sea cual sea el modelo: **$2 + ~5,5 % de
comisión de OpenRouter al comprar crédito ≈ $2,11**, más el error de estimación de las peticiones
en vuelo (sin tolerancia: una petición solo entra si su estimación cabe — § 3 "Coste acotado"),
una vez por usuario y mes. Frente al neto por suscriptor tras IVA 21 % y Lemon Squeezy
(≈ **€4,09/mes** en el plan AI mensual y ≈ **€3,11/mes** en el anual — análisis del 2026-10-24; con
IVA más alto el neto baja algo), deja margen en ambos. Si cambian precios o planes, el ajuste es
la variable (no hay multiplicadores que recalcular); la web solo habla de "asignación mensual
medida por el coste de cada petición" y no publica la cifra.
