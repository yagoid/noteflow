# NoteFlow — Monetización (Fase 4): cuenta, IA gestionada, nube E2EE

> **Estado: Fases 4.0 y 4.1 DESPLEGADAS Y OPERATIVAS** — no solo implementadas en código: producto
> real en Lemon Squeezy (variantes mensual/anual), Edge Functions desplegadas (`billing-webhook` +
> `ai-proxy`), webhook dado de alta, migraciones 0001-0003 corridas, y el flujo probado
> **end-to-end** (alta de cuenta, checkout, entitlement aplicada, chat vía el preset `noteflow`)
> — primero en modo test. **Live mode activado (2026-10-19):** store verificada, los tres productos
> copiados a live ("Copy to Live Mode"), webhook de live dado de alta y URLs de checkout de live en
> `cloudConfig.ts` (detalle en § 3, "Billing en live mode"). Cuenta NoteFlow en la app + entitlements + esquema SQL + panel Settings → Account
> (antes "Subscription"; ver "Fase 4.0 — implementación" abajo) y la **IA gestionada**: `usage_events` + `get_month_usage`
> + preset `noteflow` en el cliente + suscripción desde la app (ver § 3 "Bloque de planes") + auto-activación
> del preset al suscribirse + sección dedicada en `LlmConfigView` (ver § 3, "implementación"). El
> **proyecto Supabase real está conectado** (`electron/cloudConfig.ts`).
> Decisiones tomadas con el usuario (2026-07): backend **Supabase**, pagos por **Merchant of
> Record = Lemon Squeezy**, nube con **cifrado dual managed/e2ee** (modelo Obsidian: managed por
> defecto, E2EE estricto opt-in — decisión revisada, antes "E2EE total"; ver § 4), IA gestionada
> con **OpenRouter** como único upstream. Las opciones gratuitas actuales (IA local/API propia,
> GitHub Sync) **se mantienen**.

## Visión de producto

Dos áreas de suscripción (mensual/anual), pensadas para el usuario que "no quiere comerse la cabeza":

1. **NoteFlow AI** — LLM gestionado por NoteFlow: sin Ollama, sin comprar API keys de terceros.
   Se suma a las opciones gratuitas existentes (local / key propia), no las sustituye.
2. **NoteFlow Cloud** — nube de notas superior al GitHub Sync gratuito: sync en tiempo real
   (push por websocket, no pull cada 5 min), sin fricción de push/pull, más rápido y fiable, y con
   **historial de versiones por sección** dentro de la app (30 días; comparar y restaurar con un clic)
   frente a los commits en bruto del repo de GitHub (ver § 4 "Historial de versiones").
   Futuro no-foco: compartir notas entre usuarios en tiempo real.

   **Ventajas de Cloud que comunican la app y la web** (mantener alineadas con
   `src/i18n/{en,es}/settings.ts` → `planBenefits.cloud`, `sync.choiceCloud.points` y
   `plans.addValue.cloud`, y con `docs/src/i18n/docs/pricing.{en,es}.ts` → `cloud.bullets` y
   `compare.rows`): sync automática entre dispositivos · cifrado a elegir (Estándar o Privado de
   extremo a extremo) · historial de versiones de cada sección, 30 días, restaurable en la app ·
   nada que configurar (sin repositorio de GitHub).

**Precios (decididos 2026-07, EUR** — publicados en la app (Ajustes → Cuenta y el detalle de cada plan, ver § 3 "Bloque de planes") y en `/pricing` de la web):

| Plan | Mensual | Anual |
|---|---|---|
| NoteFlow AI | €5.99 | €49.99 |
| NoteFlow Cloud | €3.99 | €39.99 |
| NoteFlow Bundle (AI + Cloud) | €7.99 | €79.99 |

El **Bundle** es el tercer producto (resuelve la vieja duda "un paquete vs dos planes": hay ambos):
una fila `product='bundle'` activa las dos entitlements (`electron/entitlements.ts` ya lo soporta).
Las cifras de display viven en `src/lib/subscriptionPlans.ts` (`SUBSCRIPTION_PRICES`, **números**
en EUR; la autoritativa es siempre la del checkout de Lemon Squeezy — mantener en sync con las
variantes de LS y con la web). La UI las formatea por idioma con `formatPrice` (`Intl.NumberFormat`:
en → "€3.99", es → "3,99 €"), y los derivados se calculan, no se escriben a mano:
`yearlySavingsPercent` (ahorro anual, redondeado hacia abajo: Cloud 16 %, Bundle 16 %, AI 30 %),
`bundleSavings` (AI + Cloud − Bundle: 1,99 €/mes) y
`bundleUpgradeDifference` (Bundle − plan actual: +4,00 €/mes desde Cloud, +2,00 €/mes desde AI). Los
**tres productos existen en LS** y sus tres URLs están pobladas en `LEMONSQUEEZY_CHECKOUT_URLS`
(`electron/cloudConfig.ts`), así que los tres planes se pueden pagar desde la app. Ese es el único
interruptor: una URL vacía deja `<product>CheckoutConfigured` en `false` y ese plan muestra
"Coming soon" en vez del botón de pago. **Una URL por producto, y el periodo se elige en el
checkout:** la página de pago de LS de cada producto trae su propio selector Monthly / Yearly (con
el mensual marcado por defecto; verificado 2026-11-15 en la de Cloud). Por eso la app **no** tiene
interruptor de periodo propio (uno que no llegase al pago sería engañoso): enseña el precio mensual,
el anual con su ahorro debajo, y la línea "You pick monthly or yearly on the payment page"
(`t.settings.plans.periodAtCheckout`). Preseleccionar el anual requeriría los IDs de variante en el
cliente (hoy solo están en los secrets de Supabase) y `?variant=` en la URL — sin hacer.

## 1. Backend: Supabase (veredicto y caveats)

**Sí a Supabase** como backend único: Auth + Postgres/RLS + Realtime + Edge Functions + Storage en
un solo proyecto, y es Postgres debajo → portable/self-hosteable si un día hay que salir.
Cada pieza cubre una necesidad concreta:

| Necesidad | Pieza Supabase |
|---|---|
| Cuenta NoteFlow | Auth (email + OTP) |
| Entitlements, archivos de notas cifrados, metering de tokens | Postgres + RLS |
| Sync en tiempo real (lo que le falta al GitHub Sync) | Realtime |
| Proxy LLM con streaming SSE | Edge Functions (Deno) |
| Blobs grandes / adjuntos (futuro) | Storage |

**Caveats conocidos (revisar al implementar):**
- **Coste:** Pro ~25 $/mes cuando haya usuarios reales + egress. Las notas con **imágenes base64
  embebidas** engordan filas y egress → considerar cap de tamaño por archivo o mover blobs grandes
  a Storage.
- **Realtime:** `postgres_changes` escala regular con muchos suscriptores; si crece, migrar a
  canales **broadcast** por usuario (el cliente emite tras cada upsert).
- **Edge Functions:** wall-clock ~400 s y CPU baja — suficiente para el proxy (I/O-bound), pero
  chats muy largos podrían rozar el límite; si molesta, mover SOLO el proxy a Cloudflare Workers.
- **Tokens de Auth expiran ~1 h** → el preset LLM gestionado debe pedir un access token fresco por
  request (nunca guardar el JWT como si fuera una API key estática).

**Alternativas descartadas:** VPS propio + Node + Postgres (más control, demasiada operación para
un dev solo); Cloudflare Workers para todo (fragmenta la infra: auth y DB seguirían haciendo falta).

## 2. Cuenta NoteFlow + entitlements + pagos (MoR)

- **Auth:** Supabase Auth con **email + OTP de 8 dígitos** (longitud configurable en GoTrue; la UI
  y el CLI no la fijan: el copy dice "código" y el CLI acepta 6–10 dígitos) (sin deep links; misma UX de "código"
  que el Device Flow de GitHub ya establecido en la app). La sesión vive en el **proceso main**,
  espejo del patrón `githubSync`: refresh token cifrado con `safeStorage` en `settings.json`
  (sección `account`), **nunca cruza al renderer** — el renderer solo ve estado público
  (`{email, signedIn, entitlements, entitlementsKnown, entitlementsFetchedAt, sessionLocked, …}`).
- **Resiliencia de sesión y entitlements (cliente, `electron/account.ts` + puro en
  `electron/entitlementsRetry.ts`):** con el checkout en live, un fallo puntual no puede dejar a un
  usuario que paga viendo "Subscribe" (riesgo de doble cobro) ni con la IA bloqueada.
  - **Desconocidas ≠ falsas.** `AccountStatus.entitlementsKnown` es `false` hasta el primer fetch
    OK (o hasta restaurar la cache). Mientras tanto `entitlements` es un placeholder y **ningún
    consumidor actúa sobre él**: el preset `noteflow` se deja usar (`isManagedAiUsable`: sesión y
    (`ai` o desconocidas) — el proxy es el juez, responde 403 si no hay plan); `PlanDetail`,
    `CloudPanel`, `LlmConfigView` y `AccountPanel` no pintan ninguna oferta (ni precio, ni checkout,
    ni cambio a Bundle) ni el estado "sin plan" ni el botón Enable de Cloud, sino un aviso neutro
    **"Couldn't verify your plan yet — Retry"** (`PlanUnknownNotice`, Retry =
    `accountRefreshEntitlements`; en Ajustes → Cuenta, dentro de la tarjeta "Your plan"); las
    etiquetas de precio de las cards (`useOfferTag`) desaparecen. `cloudSync.removeRemoteByPathKeys` con entitlements **no verificadas**
    — desconocidas **o restauradas de la cache** (`account.areEntitlementsFromCache()`) — intenta el
    tombstone y **nunca** cae al `DELETE` físico (lanza → la op sigue en el journal); decisión pura
    `planRemoteDelete` en `cloudSyncLogic.ts` (ver § 4 "Deletes = tombstones"). Para las ofertas, en
    cambio, la cache **sí** cuenta como conocida (una cache `ai:false` muestra las ofertas: aceptado).
    Helpers puros del renderer en `src/lib/subscriptionPlans.ts` (`isPlanUnknown`,
    `isPlanOffered`, `isBundleUpgradeOffered`, `productOffer`, `hasKnownEntitlement`, y `activePlan` — el plan que se **nombra** en la línea de
    identidad del pie del sidebar: ambas entitlements → `bundle`, si no `cloud`/`ai`; desconocidas o
    ninguna → `null`, así que dos suscripciones sueltas AI + Cloud también se leen como Bundle).
  - **Cache persistida:** cada fetch OK guarda `settings.json` → `account.entitlementsCache =
    {userId, ai, cloud, fetchedAt}` (no es secreto). Al cargar solo se usa si `userId` coincide con
    el de la sesión guardada (`parseEntitlementsCache`): entonces `entitlementsKnown` es `true` desde
    el arranque y "Last checked" muestra la hora cacheada; el fetch de fondo del boot la sobrescribe.
    Se borra con la sesión (`clearSession`). `persistAccountSettings` reemplaza la sección entera,
    así que rotación de token y cache se construyen siempre desde el `accountSettings` **actual**.
  - **Reintentos:** todo fallo transitorio (`network`, `refreshFailed` = 5xx/PostgREST/refresh de
    token fallido, `sessionLocked`) programa un reintento con backoff (`entitlementsRetryDelayMs`:
    5 s, 15 s, 30 s, 1 min, 2 min, 5 min y tope 10 min, ±20 % de jitter). No se reintenta
    `notConfigured` ni `notSignedIn`. Un éxito resetea el contador; sign-out o cambio de identidad
    cancelan lo pendiente. Además se reintenta **ya** en `powerMonitor` `'resume'` y al volver la
    red: el main de Electron no tiene evento `online`, así que mientras haya un reintento pendiente
    se sondea `net.isOnline()` cada 10 s y un flanco offline→online lo dispara. El primer fetch de
    `verifyOtp` (best-effort) entra en el mismo backoff si falla. `refreshEntitlements` es
    single-flight por generación de sesión.
  - **Token con resultado discriminado:** internamente `getAccessTokenResult()` devuelve
    `{ok:true, token}` o `{ok:false, reason: 'noSession'|'network'|'server'|'locked'}`;
    `getAccessToken()` (realtime, `ai:llm-usage`) es un wrapper fino que devuelve `string|null`.
    `refreshEntitlements` lo mapea a `notSignedIn` / `network` / `refreshFailed` /
    `sessionLocked`, así que "Refresh" offline dice "no hay conexión", no "Sign in first". Los
    helpers REST de Cloud (`cloudKeys.supabaseRest` / `callCloudKeysFn`) usan también la versión
    discriminada y lanzan un error **etiquetado por motivo** (`electron/cloudAccessErrors.ts`, puro y
    testeado: `not-signed-in` solo para `noSession`, `account-unreachable` para `network`/`server`,
    `session-locked` para `locked`); el pull de `cloudSync` y los `catch` de `cloudKeys` lo traducen
    con `cloudAccessErrorMessage` (también un `fetch failed`/timeout cuenta como "inalcanzable"), así
    que con sesión y sin red Cloud dice "Can't reach NoteFlow Cloud…", no "Sign in…".
  - **Sesión bloqueada (`sessionLocked`):** si `safeStorage` no puede descifrar el refresh token
    (Linux antes de desbloquear el llavero, el usuario deniega el Keychain en macOS) **no** es un
    sign-out: el blob se queda en disco, `signedIn` sigue a `true`, `AccountStatus.sessionLocked`
    se pone a `true` y el backoff/resume/Refresh reintentan el descifrado (un descifrado OK lo
    limpia). `AccountPanel` muestra un aviso recuperable (Retry / Sign out). Mientras está
    bloqueada no se rota ni persiste nada (no se puede refrescar). Solo un 400/401 de GoTrue al
    refrescar (token revocado) cierra la sesión.
  - **Generación de sesión:** `sessionGeneration` se incrementa en `clearSession` y en cada
    sign-in (`verifyOtp`). `refreshAccessToken` y `refreshEntitlements` la capturan antes de la red y,
    si cambió, **descartan** el resultado (ni persisten el token rotado — eso resucitaría la sesión
    tras un sign-out en vuelo — ni asignan access token, ni aplican/cachean entitlements).
  - **Persistencia que no pierde tokens:** si escribir `settings.json` falla tras una rotación, el
    access token nuevo y el refresh token rotado se quedan en memoria (`accountSettings` es la
    fuente de verdad), se reintenta la escritura (3 intentos inmediatos, luego `pendingPersist` +
    reintento cada 30 s y en cada operación de cuenta) y `loadAccountSettings` no relee el disco
    obsoleto mientras haya escritura pendiente. Ya no se reporta como error de red. Igual con el
    **sign-out**: si no se puede borrar la sección `account` del disco queda `pendingClear` (mismos
    reintentos), para que una sesión cerrada no reaparezca tras reiniciar. `main.ts` llama a
    `account.flushAccountPersistence()` en `before-quit` como último intento.
  - **Access token rechazado:** un 401 de PostgREST (fetch de entitlements) o del proxy de NoteFlow
    AI (`friendlyChatError`) llama a `account.invalidateAccessToken()`: el siguiente uso acuña uno
    nuevo — o, si el refresh token también está revocado, el 400/401 del refresh cierra sesión
    limpiamente — en vez de reutilizar uno muerto hasta su caducidad local.
  - **Logout local:** `signOut` llama a `POST /auth/v1/logout?scope=local` (también el CLI en
    `cloud logout`): sin `scope=local` GoTrue revoca **todas** las sesiones del usuario (otros
    dispositivos y el CLI).
  - **`settings.json` en 0600:** todos los writers del `settings.json` de `userData` (`main.ts`,
    `account.ts`, `githubSync.ts`, `cloudSync.ts`, `cloudKeys.ts`) escriben vía
    `electron/settingsFile.ts` (`writeSettingsFile`): atómico (tmp creado en `0600` + rename; mismo
    idioma que el CLI) y nunca guardan el `{}` de un fichero ilegible — detalle en
    `architecture.md` § almacenamiento. Windows no cambia (ACLs del perfil).
- **Entitlements agnósticos al proveedor de pago:**
  `subscriptions(user_id, product 'ai'|'cloud'|'bundle', status, renews_at, provider, provider_ref)`
  poblada exclusivamente por los **webhooks del MoR** (Edge Function `billing-webhook`, valida
  firma). El cliente lee sus filas vía RLS (`user_id = auth.uid()`). Cambiar de proveedor de pago
  no toca el cliente.
- **Merchant of Record: Lemon Squeezy** (decidido 2026-07; ~5% + 0,50 por transacción). Razón:
  como vendedor particular/autónomo en España, el MoR es el vendedor legal y gestiona el **IVA por
  país de la UE** (con Stripe directo tocaría OSS/VIES y declarar IVA por país). El checkout se
  abre en el navegador vía el IPC `account:open-checkout` (main construye la URL con
  `checkout[custom][user_id]=<uuid>` — la correlación del webhook — y la abre con
  `shell.openExternal`; el userId nunca cruza al renderer). Implementado en la fase 4.1.
- **Gestionar la suscripción — customer portal de LS (implementado en cliente + función; deploy
  pendiente del operador, ver `supabase/README.md` § 5.1):** cancelar, cambiar de plan, actualizar
  la tarjeta y ver facturas solo se hace en el portal de Lemon Squeezy. Ajustes → Cuenta
  (`AccountPanel`, dentro de la tarjeta "Your plan") muestra **"Manage subscription"** + hint cuando `AccountStatus.hasBillingSubscription`
  — derivado en main con `hasBillingSubscription(rows)` (`electron/entitlements.ts`): alguna fila con
  `provider='lemonsqueezy'` **en cualquier estado** (past_due necesita la tarjeta; una
  cancelada/expirada conserva sus facturas); las comps `provider='manual'` **no** lo ven, y es `false`
  mientras las entitlements son desconocidas. Por eso el fetch de entitlements pide
  `select=product,status,renews_at,provider`; el flag se cachea con ellas
  (`entitlementsCache.billing`, opcional — caches antiguas → `false` hasta el fetch del boot;
  `parseCachedBillingFlag` en `entitlementsRetry.ts`). El enlace `urls.customer_portal` de LS es
  **pre-firmado y caduca a las 24 h**, así que no se guarda desde el webhook: el IPC
  `account:open-billing-portal` llama (`account.resolveBillingPortal`, con el access token) a la
  Edge Function **`supabase/functions/billing-portal`** (Deno, cero deps, verify JWT; flujo completo
  en `logic.ts` con `fetch` inyectado, testeado en `tests/supabase/billing-portal.test.ts`): resuelve
  al usuario por `/auth/v1/user`, lee **sus** filas `provider=eq.lemonsqueezy` con el service role y
  filtro explícito `user_id`, elige la más relevante (`pickPortalSubscription`: active > past_due >
  canceled > expired, luego `renews_at` y `created_at` más recientes; `provider_ref` solo numérico) y
  pide `GET https://api.lemonsqueezy.com/v1/subscriptions/<id>` con el secreto
  **`LEMONSQUEEZY_API_KEY`** → `{url}` validada (https + `lemonsqueezy.com`/subdominio, sin
  credenciales ni puerto). Errores `{error:{message,code}}`: `missing_token`/`invalid_token` 401,
  `no_subscription` 404, `provider_error`/`provider_unreachable`/`invalid_portal_url` 502,
  `not_configured`/`query_failed` 500. **Fallback** en main ante **cualquier** fallo (función sin
  desplegar, sin secreto, sin red, sin fila, LS caído, URL fuera de la allowlist): abre el portal
  genérico de la store `LEMONSQUEEZY_STORE_PORTAL_URL` (`https://<store>.lemonsqueezy.com/billing`,
  derivado de `LEMONSQUEEZY_CHECKOUT_URLS` en `cloudConfig.ts` con `deriveStorePortalUrl`), donde el
  cliente entra con el correo de la compra; la UI lo explica con una nota (`via: 'storePortal'`).
  Main **revalida** toda URL con la misma allowlist (`parseBillingPortalUrl`,
  `electron/billingPortal.ts`, testeado en `tests/electron/billingPortal.test.ts`) antes de
  `shell.openExternal`. Sin ningún portal posible → `errorCode: 'billingPortalUnavailable'`. Igual
  en la build de Microsoft Store (compra y gestión son las mismas que en la directa).
- **Pasar al Bundle teniendo ya AI o Cloud = CAMBIO DE PLAN, no segunda suscripción (implementado
  en cliente + función `billing-change-plan`, 2026-11-14; función desplegada y secreto `LEMONSQUEEZY_BUNDLE_UPGRADE_MAP` puesto el 2026-11-23,
  **sin probar aún un cambio de plan real** — pasos 4–5 de `supabase/README.md` § 5.2):** antes, con una sola de las dos, la UI solo ofrecía comprar la otra
  (el Bundle exigía que faltaran ambas) y pasarse al Bundle por checkout habría sido una **segunda**
  suscripción cobrando el producto ya pagado dos veces. Ahora:
  - **Cuándo se ofrece:** `canUpgradeToBundle(rows)` (`electron/entitlements.ts`, en main, sobre las
    mismas filas del fetch de entitlements): exactamente una de AI/Cloud y procede de **exactamente
    una** fila `active` `provider='lemonsqueezy'` con `product` `ai`|`cloud`. Llega al renderer como
    `AccountStatus.bundleUpgradeAvailable` (`false` mientras las entitlements son desconocidas; se
    cachea como `entitlementsCache.bundleUpgrade`, opcional → `false` en caches antiguas,
    `parseCachedBundleUpgradeFlag`). **No** se ofrece con una comp `manual` (no hay nada que cambiar
    en LS), con dos suscripciones sueltas AI + Cloud (ya tiene ambas) ni con dos filas activas del
    mismo producto (ambiguo). La oferta es entonces `productOffer(account, <el otro>) === 'upgrade'`
    y se pinta con `BundleUpgradeOffer` (`PlanOffers.tsx`): valor, "tu suscripción pasa a Bundle, no
    pagas dos", el **diferencial** (`bundleUpgradeDifference`; el cliente no conoce el periodo de la
    suscripción, así que muestra el mensual y el anual: "+4,00 €/mes · +40,00 €/año si pagas anual"),
    el total del Bundle y "Switch to Bundle". En Ajustes → Cuenta va **plegado** (fila "Add NoteFlow AI
    to your plan" con chevron; "Not now" la pliega); en el detalle de Cloud / NoteFlow AI (el usuario lo
    eligió) va desplegado en la caja del plan.
  - **Con un plan suelto mejorable, la mejora es la ÚNICA oferta del otro producto** (`isPlanOffered`,
    2026-11-15): antes Cuenta y el selector de IA ofrecían además el otro producto **suelto** (Cloud +
    AI suelta = 9,98 €/mes, más caro que el Bundle de 7,99 €). Si `bundleUpgradeAvailable` es `false`
    (comp `manual`, dos filas del mismo producto…) el otro producto **sí** se ofrece suelto (checkout
    propio, plegado en Cuenta con la nota "Billed as a separate subscription"): comprar un producto
    distinto nunca cobra dos veces el que ya tiene, mientras que un checkout de Bundle encima sí lo
    haría, y avisar de "cancela el actual" deja el doble cobro en manos del usuario. Tests:
    `tests/lib/subscriptionPlans.test.ts`.
  - **Confirmación en la app:** no hay página de checkout que muestre el cargo, así que "Switch to
    Bundle" abre un panel de confirmación con el aviso de **prorrateo** (i18n `settings.account.upgrade*`): se abona
    lo no usado del periodo actual, se cobra **ya** solo la diferencia a la tarjeta guardada, desde la
    próxima renovación se paga el Bundle con el **mismo ciclo** mensual/anual y la fecha de renovación
    no cambia. Solo "Confirm upgrade" llama al IPC `account:upgrade-to-bundle`.
  - **Servidor — Edge Function `supabase/functions/billing-change-plan`** (Deno, cero deps, verify
    JWT; `logic.ts` con `fetch` inyectado, testeado en `tests/supabase/billing-change-plan.test.ts`).
    `POST {"plan":"bundle"}`: resuelve al usuario (`/auth/v1/user`), lee **todas** sus filas con el
    service role (`pickUpgradeSubscription`, espejo de `canUpgradeToBundle` + `provider_ref`
    numérico: 409 `already_entitled` si ya tiene ambas por cualquier vía, 404 `no_subscription`,
    409 `multiple_subscriptions`), `GET /v1/subscriptions/<id>` en LS y: si su variante **ya es de
    bundle** → 200 `{ok, changed:false}` sin volver a parchear (reintento, doble clic, webhook en
    vuelo); si LS no la da por `active` sin `cancelled` (cancelada-aún-pagada, `past_due`, `paused`,
    `on_trial`) → 409 `subscription_not_active` (cambiarle el plan a una cancelada la reanudaría en
    silencio: el usuario la reactiva antes desde el portal); si no, `PATCH /v1/subscriptions/<id>`
    con `variant_id` = la variante de Bundle **del mismo intervalo** e **`invoice_immediately:
    true`** (prorrateo activo — sin `disable_prorations` — y cobro inmediato de la diferencia en vez
    de sumarla a la próxima factura, el default de LS: así no cabe "mejorar, usar el Bundle y
    cancelar antes de renovar" sin pagar la diferencia). La variante destino sale del secreto nuevo
    **`LEMONSQUEEZY_BUNDLE_UPGRADE_MAP`** (`"<variante ai|cloud>:<variante bundle>,…"`), que se
    valida contra `LEMONSQUEEZY_VARIANT_MAP` (origen ai/cloud, destino bundle; si no, 500
    `not_configured`) para no mover nunca a un cliente a una variante que el webhook no reconozca
    como `bundle` (cobrado sin entitlement). `parseVariantMap` está duplicado del webhook (cada
    función se despliega autocontenida); el test fija que ambos parsean igual. Otros errores: 401
    `missing_token`/`invalid_token`, 400 `unsupported_plan`, 502 `provider_error`/
    `provider_unreachable`, 500 `not_configured`/`query_failed`; forma `{error:{message,code}}` como
    `billing-portal`.
  - **Entitlements sin duplicar ni perder:** la función **no escribe** en `subscriptions`. LS manda
    `subscription_updated` + `subscription_plan_changed` de la **misma** suscripción (mismo
    `data.id`) con el `variant_id` nuevo; `billing-webhook` lo mapea a `product='bundle'` y
    `apply_subscription_event` hace upsert sobre `(provider, provider_ref)` actualizando `product`
    en **la misma fila** (también por el camino sin `user_id`). Una sola fila → ni doble
    entitlement ni pérdida; el webhook sigue siendo el único escritor.
  - **Cliente:** `account.upgradeToBundle()` (POST con el access token, timeout 40 s;
    `planChangeOutcome` en `electron/planChange.ts` traduce la respuesta a
    `planChangeUnavailable` / `planChangeNotEligible` / `planChangeSubscriptionInactive`; testeado en
    `tests/electron/planChange.test.ts`). **Sin fallback** (a diferencia del portal): un fallo nunca
    abre un checkout. Tras el OK re-pide entitlements a los 2/4/8/15/30 s (generación de sesión
    capturada) hasta ver ambas; la auto-activación de la superficie nueva (§ 3 "Auto-activación…",
    punto 2) se dispara sola por la transición `false→true`.
  - **Dos suscripciones sueltas AI + Cloud (€9,98/mes vs €7,99 del Bundle):** **no** se fusionan
    automáticamente (la app no ofrece nada: ya tiene ambas; la función respondería
    `already_entitled`). Si un cliente lo pide, a mano: runbook en `supabase/README.md` § 5.2.
  - **Mensual vs anual:** el cambio conserva el intervalo (mensual → Bundle mensual, anual → Bundle
    anual). Cambiar de intervalo no se ofrece en la app (portal de LS / operador).
  - ⚠️ **A verificar en test mode antes de publicar la app** (no se ha llamado a la API real): que
    el `PATCH` con solo `variant_id` basta para mover entre **productos** distintos de la store (si
    LS exigiera también `product_id`, añadirlo en `buildPlanChangeBody`), el importe prorrateado que
    factura de verdad, y qué pasa si el cobro inmediato falla (se espera `past_due` vía webhook).
  - ⚠️ **Si el cobro inmediato falla (riesgo conocido, sin mitigar):** el `PATCH` ya ha cambiado la
    variante, así que la función responde OK y la UI ya ha dicho "Plan changed". Si LS pone la
    suscripción en `past_due`, el webhook deja **la misma fila** en `product='bundle'`,
    `status='past_due'` → `computeEntitlements` da `{ai:false, cloud:false}`: el usuario pierde
    **también** el AI/Cloud que ya tenía pagado (y la regla de pérdida apaga esa superficie, § 3
    punto 3). Además las superficies de planes vuelven a ofrecer los **checkouts** de AI, Cloud y Bundle (ninguna
    entitlement, `bundleUpgradeAvailable` en `false`), lo que invita a una segunda suscripción en vez
    de arreglar la tarjeta. Salida actual: "Manage subscription" (la fila sigue siendo de LS) para
    actualizar la tarjeta; al cobrar, LS la vuelve a `active` y el webhook restaura ambas.
    Pendiente: decidir si se acepta o se mitiga (p. ej. aviso de `past_due` en Ajustes →
    Cuenta, y no ofrecer checkouts con una fila de LS `past_due`).
- **Borrado de cuenta (backend implementado; cliente en móvil y escritorio):** Edge Function
  **`supabase/functions/delete-account`** (mismo patrón que `billing-portal`: `logic.ts` con `fetch`
  inyectado, testeado en `tests/supabase/delete-account.test.ts`; verify JWT). `POST` sin body →
  `{ok:true}` 200 · 401 `missing_token`/`invalid_token` · **502 `billing_cancel_failed`** (no se
  pudo cancelar una suscripción de LS → **no se ha borrado nada**) · 500 resto
  (`auth_unreachable`/`query_failed`/`delete_failed`/`not_configured`); errores
  `{error:"<code>", message}` (string, no el objeto de billing-portal: contrato del móvil). Orden:
  1) usuario por `/auth/v1/user`; 2) por **cada** fila `provider='lemonsqueezy'` (aunque aquí esté
  `expired`: un reembolso total la expira sin cancelarla en LS) `GET /v1/subscriptions/<id>` y, si
  LS no la da por `cancelled`/`expired`, `DELETE` (= cancelar; el periodo pagado se agota sin más
  cobros); **cualquier** 404 de LS = 502 (key de test o fila de test: nunca borrar a ciegas); 3)
  `DELETE` con service role de
  `USER_DATA_TABLES` (`files`, `file_versions` —justo después de `files`, desde la 0016—, `user_keys`,
  `usage_events`, `ai_autocomplete_daily` —desde la 0018—, `subscriptions` — el test las ata a las
  tablas `on delete cascade` de las migraciones); 4) `DELETE /auth/v1/admin/users/<id>`. Idempotente:
  un reintento ve las suscripciones ya canceladas, los deletes son no-ops, admin 404 = éxito y un
  token cuyo usuario ya no existe (`user_not_found`) responde 200. `feedback` se conserva anónimo
  (`on delete set null`). Los eventos de LS que llegan después (`subscription_cancelled`/`expired`
  con el `user_id` borrado) violan la FK: `billing-webhook` responde 200 `ignored` ante un 409
  `23503` (`isUnknownUserViolation`) en vez de dejar a LS reintentando; si el estado **crudo** de LS
  (`MapResult.lemonStatus`, porque `STATUS_MAP` pliega `cancelled` en `active`) no es
  `cancelled`/`expired` (`deletedUserEventAction` → `'alert'`: checkout pagado tras el borrado,
  suscripción reanudada, `user_id` ajeno) loguea `console.error` "CANCEL subscription … in Lemon
  Squeezy" para el operador. Despliegue:
  `supabase/README.md` § 9; páginas públicas `/privacy#deletion` y `/delete-account` (web.md).
  - **Cliente de escritorio** (Ajustes → Cuenta → **Delete account**, solo con sesión; réplica
    del móvil `noteflow-mobile/src/core/accountSession.ts` `deleteAccount`):
    `account.deleteAccount()` (`electron/account.ts`) → `POST ${SUPABASE_URL}/functions/v1/delete-account`
    (`DELETE_ACCOUNT_FN_URL`, Bearer + apikey, sin body, timeout 45 s) con el token de
    `getAccessTokenResult()` (refresca si caduca en <60 s). La respuesta la lee la función pura
    `deleteAccountOutcome` (`electron/deleteAccount.ts`, `tests/electron/deleteAccount.test.ts`):
    2xx → borrada · 401 → `invalidateAccessToken` y **un** reintento con token nuevo; si en ese
    reintento el refresh token también es rechazado (la sesión se limpia sola) → `{ok:true,
    accountGone:true}` (lo más probable: un intento anterior borró la cuenta y se perdió la
    respuesta); un segundo 401 → `sessionExpired` · 502 **con** `billing_cancel_failed` →
    `deleteBillingFailed` (no se borró nada) · resto (500, 404 sin desplegar, 502 de pasarela) →
    `deleteFailed` · red/timeout → `network`. Cualquier fallo deja la sesión **como estaba**.
    Tras 2xx: `clearSession()` + notificar, como un sign-out pero **sin** `/logout` (el usuario ya
    no existe) — el flanco de sign-out de `handleAccountStatusChanged` hace el teardown habitual
    (Cloud off, sesión de claves borrada, IA → BYO). Encima, el handler IPC **`account:delete`**
    (`main.ts`) apaga Cloud otra vez como red de seguridad (`disableCloudSync` +
    `stopCloudAutoSync`; **no toca las notas locales** ni el journal) y **borra el registro
    `accountRestore`** que acaba de escribir ese flanco (una cuenta nueva con el mismo email no debe
    heredar la reactivación de la borrada). Con guarda de `sessionGeneration`: si la sesión cambió
    durante la petición, no se aplica nada a la sesión actual (`staleSession` si es otra sesión
    viva, y el handler se salta su teardown). UI en `AccountPanel` (ver § "UI" más abajo).
- **Webhook de billing (implementado):** Edge Function `supabase/functions/billing-webhook`
  (Deno, cero dependencias) — verifica la firma HMAC-SHA256 de la cabecera `X-Signature` contra el
  body crudo (secret en `LEMONSQUEEZY_WEBHOOK_SECRET`; comparación constant-time vía
  `crypto.subtle.verify`), traduce el variant ID de LS a nuestro `product` con el env
  `LEMONSQUEEZY_VARIANT_MAP` (`"890123:ai,890124:cloud,..."`), mapea estados
  (`on_trial|active|cancelled → 'active'` — la suscripción cancelada sigue pagada hasta `ends_at`,
  coherente con el comentario de `electron/entitlements.ts`; `past_due|unpaid|paused →
  'past_due'`; `expired → 'expired'`) y aplica el evento con la RPC idempotente
  `apply_subscription_event` (migración 0002, redefinida en la **0010**: con `user_id` es un único
  `INSERT … ON CONFLICT (provider, provider_ref) DO UPDATE … WHERE excluded.updated_at >=
  updated_at` — la versión de 0002, UPDATE y luego INSERT … DO NOTHING, perdía en silencio el
  evento más nuevo si dos de una suscripción nueva llegaban a la vez; el `user_id` no se cambia en
  conflicto; sin `user_id` en custom_data solo actualiza, nunca inserta). Eventos no procesables
  (variante desconocida, `data.type` ≠ `subscriptions`, payload malformado) → 200 `{ignored}` para
  no entrar en el bucle de reintentos de LS. La lógica pura vive en `logic.ts` (agnóstica de Deno)
  y está testeada en `tests/supabase/billing-webhook.test.ts`. Deploy con `--no-verify-jwt` (LS no
  manda JWT).
- **Endurecimiento del webhook (desplegado 2026-10-21: migración 0010 aplicada y `billing-webhook`
  v6; eventos nuevos suscritos en el webhook de live — ver `supabase/README.md` § 5):**
  - **`test_mode`:** `mapLemonEvent(payload, variantMap, { allowTestMode })` ignora los eventos con
    `meta.test_mode === true` (`{ignored: "test mode event"}`) salvo que el secreto
    `LEMONSQUEEZY_ALLOW_TEST_MODE=true` (solo proyectos de prueba, **nunca** producción). Es un
    segundo filtro, además del variant map con solo IDs de live (test y live comparten secreto).
  - **`custom_data.user_id` validado como UUID** (`isUuid`): un valor basura (la URL del checkout
    es pública) se trata como ausente → camino de solo-update + `console.warn`, en vez de un 500
    por el cast a `uuid` que dejaría a LS reintentando para siempre.
  - **Reembolsos:** `subscription_payment_refunded` (`data.type 'subscription-invoices'`, la
    suscripción en `data.attributes.subscription_id`) → `MapResult` `{kind: 'expire',
    providerRef}` **solo si el reembolso es total** (factura `status === 'refunded'`); un
    `partial_refund` se ignora y se loguea (decide el operador). El index llama a la RPC
    `expire_subscription_ref(provider, provider_ref)` (0010), que pone `status='expired'` y
    **`updated_at='infinity'`**: LS no cancela la suscripción al reembolsar, así que siguen
    llegando eventos más nuevos (`subscription_updated`; y `subscription_cancelled`, que mapeamos
    a `active` hasta `ends_at`) que, con `now()`, la reactivarían vía el guard de orden; con
    `infinity` ningún evento puede ganarle. Nada más lee `subscriptions.updated_at` (cliente:
    `product,status,renews_at,provider`; ai-proxy y RLS de `files`: `product,status`). Un reembolso antes de
    que exista la fila es no-op (devuelve 0, se loguea). Hay que **suscribir
    `subscription_payment_refunded` y `subscription_plan_changed`** en el webhook de LS.
    - ⚠️ **Cancelar la suscripción en LS es OBLIGATORIO** tras todo reembolso total (automático o
      manual): LS no la cancela, y con la fila bloqueada en `infinity` nuestro lado ya no reacciona,
      así que el cliente seguiría pagando **sin acceso** → contracargos / riesgo de consumo. El log
      del webhook lo recuerda (`… expired after a full refund — CANCEL subscription <id> in Lemon
      Squeezy`).
    - ⚠️ El webhook no distingue qué factura se reembolsa: el reembolso total de una factura
      **antigua** expira también el periodo actual ya pagado. Reembolsar a sabiendas (runbook en
      `supabase/README.md` § 5).
  - **Reconciliación (revisión manual, NO automática):** `expire_stale_subscriptions()` (0010,
    service role) expira las filas `provider='lemonsqueezy'` `active` con `renews_at < now() - 7
    días` (red de seguridad ante un `subscription_expired` perdido); nunca toca `provider='manual'`
    ni `renews_at` null y no cambia `updated_at`. **Tiene falsos positivos:** `renews_at` solo
    avanza con el `subscription_updated` de cada renovación; si se pierde esa entrega, un cliente
    que **sí paga** queda con el `renews_at` viejo y se expiraría — y el siguiente evento de LS
    puede tardar un mes (un año en el anual) salvo reenvío manual. Por eso el flujo documentado
    (README § 5, paso 6) es: listar candidatos con el mismo predicado → comprobar cada
    `provider_ref` en LS → expirar solo los confirmados (o reenviar desde el log de webhooks de LS
    el último `subscription_updated` si LS la da por activa). Recuperación de un error: reenviar
    ese evento o `set status='active', renews_at='<real>'`. Agendarla con `pg_cron` es **opcional
    y solo aceptando** ese riesgo; la migración no la programa.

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
  `.agents/context/ai.md` § chat agéntico). Los **errores del upstream nunca se reenvían tal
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
  en `supabase/README.md` § 6). **Retirarlo = `enabled = false` + `replaced_by = <sucesor>`**: el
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
    `openai/gpt-5.6-sol` ≈ $8,5) ya no se admite con un presupuesto de $2 — es una estimación, no una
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
    `reasoning: {effort}`; el del cliente se descarta. Hoy solo `openai/gpt-5.6-sol` (`low`).
  - **`cost_index` (`GET /models`):** coste de un mensaje típico (mezcla `0,9 × price_in + 0,1 ×
    price_out`, ~90 % entrada en el chat agéntico) relativo al modelo `recommended` (o al primero),
    redondeado, mínimo 1 (`costIndexes`). Con el catálogo actual: deepseek 1, luna 2, haiku 1,
    mimo 2, sol 29. El cliente etiqueta "(≈N× quota)" desde 2. Ni `GET /models` ni `GET /usage`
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
    `gpt-5.6-sol` reserva ~8 % de los $2; una de deepseek, < 1 %): por eso el 429 —y su texto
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
      no ejercitado). Lo probado y lo pendiente en la app está en `ai.md` § Autocompletado.
- **Endpoint `GET .../ai-proxy/usage`:** devuelve `{used, limit}` en **unidades legacy** (ver "Cuota
  por coste real": solo el cociente significa algo) tras resolver el token a `user_id`, **sin gate
  de entitlement** (ver el consumo es inocuo y sigue siendo útil tras caducar la suscripción).
  Desde la 0018 añade `autocomplete: {used, limit}` (ver "Autocompletado en el editor"). Lo
  consume el IPC `ai:llm-usage` (main pide un access token fresco; devuelve `null` ante cualquier
  fallo — la UI solo oculta la barra) que alimenta la barra de consumo de la **sección NoteFlow AI**
  de `LlmConfigView`, que desde esta versión muestra un **porcentaje** ("N% of this month’s AI
  allowance used").
- **Upstream OpenRouter:** una key, cientos de modelos, cambiar el catálogo sin tocar infra
  (sobrecoste ~5%, asumido). Catálogo curado actual (0013; todos tool-calling **y con visión**;
  precios de lista USD/1M entrada/salida del 2026-10-24), en orden:
  `deepseek/deepseek-v4.1-flash-1017` (0,15/0,60, **recomendado** y por defecto; tarifa punta ×2
  entre semana 01-04 y 06-10 UTC — se guarda el precio base, el cobro real lo da `usage.cost`),
  `openai/gpt-5.6-luna` (0,20/1,20), `anthropic/claude-haiku-5.5` (0,10/0,50),
  `xiaomi/mimo-v2.6-pro` (0,435/0,87) y `openai/gpt-5.6-sol` (4/20, `reasoning_effort: low` — el
  más listo y el más caro). **Retirados con sucesor** (`enabled = false` + `replaced_by`):
  `deepseek/deepseek-v4-pro` y `deepseek/deepseek-v4-flash` → `deepseek-v4.1-flash-1017`;
  `xiaomi/mimo-v2.5-pro` → `mimo-v2.6-pro`; `anthropic/claude-haiku-4.5` → `claude-haiku-5.5`;
  `x-ai/grok-4.5` (a $2/$6 daba ~50-75 mensajes al mes) y `moonshotai/kimi-k3` → `gpt-5.6-sol`. El
  **orden importa**: el primero es el modelo por defecto de facto (`suggestedModels[0]`). Ese es el
  catálogo de la 0013 y de los dos respaldos (`FALLBACK_MODEL_CATALOG` + `FALLBACK_MODEL_ALIASES` en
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
  `gpt-5.6-sol` vía alias en un build anterior a b74fad0). En los presets BYO el modelo es libre y
  **no** se toca.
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
  4. **`BundleUpgradeOffer`**: ver § 2 "Pasar al Bundle".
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
     nuevo o vuelta de la misma cuenta, da igual; ver § 4 "Cerrar sesión" → "Al iniciar sesión".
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
  (`account.entitlementsCache`, ver § 2; `account.areEntitlementsFromCache()`) **no** son
  observaciones frescas: ni fijan ni mueven la baseline, así que ni desconocida→`true` ni
  cacheada-`false`→`true` cuentan como transición. Solo una transición posterior **para la misma
  identidad** en el mismo proceso (p. ej. pagar en el navegador → volver → "Refresh" en Ajustes
  → Cuenta) activa la superficie. **La identidad se re-arma en cada cambio de `signedIn`/email**
  — necesario porque la UI permite sign-out + sign-in sin reiniciar la app: sin este reset, una cuenta
  B que YA tenía la entitlement antes de este proceso (y se loguea después de que la cuenta A, sin
  entitlement, cierre sesión) heredaría la baseline `false` de A y se activaría por este camino al
  reflejar por primera vez su propia entitlement `true` (en un login, la activación es cosa del punto
  1, no de la baseline). Activar Cloud pausa GitHub Sync (exclusión mutua, ver § 4 "Settings UI" →
  "Exclusión mutua"); el desbloqueo de claves lo resuelve el flujo normal (`runCloudSyncCycle`: auto-unlock
  managed; e2ee → formulario de passphrase; sin claves aún → setup en la tarjeta Cloud). Si las notas
  en disco vienen de **otra** cuenta, la activación pasa por la puerta de origen y el ciclo no sube ni
  baja nada hasta que el usuario elige (§ 4 "Sync engine" → "Origen del dir de notas — la puerta de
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
     (ver § 4 "Gating"); las notas siguen en local.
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
  arriba, punto 1, y § 4 "Cerrar sesión" → "Al iniciar sesión").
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
  `expire_stale_subscriptions` (README § 5, paso 6 — `pg_cron` solo si se aceptan sus falsos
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

## 4. NoteFlow Cloud — nube de notas cifrada (managed | e2ee)

**Decisión (2026-07, revisada): modelo Obsidian Sync — dos modos de cifrado a elegir.** El modo
**estándar "managed"** es el DEFAULT (cero secretos que guardar; el operador custodia la clave y
técnicamente podría leer las notas — se comunica con honestidad en la UI) y el modo **privado
"e2ee"** es opt-in (E2EE estricto con passphrase + recovery: el servidor solo ve ciphertext, ni
el operador puede leer). La decisión original "E2EE total" se relajó porque obligar a todo
usuario a custodiar una passphrase es hostil para el usuario medio; el E2EE queda como feature
diferencial de privacidad, no como peaje.

> **Estado: tramos 1, 2, 3 y 4 implementados + modo dual managed/e2ee.** Tramo 1 (fundación):
> migración `supabase/migrations/0004_cloud.sql` (`user_keys` + `files` + RLS) y
> `electron/cloudCrypto.ts` (capa criptográfica pura, testeada en
> `tests/electron/cloudCrypto.test.ts`). Tramo 2 (motor de sync): `electron/cloudKeys.ts`
> (sesión de claves), `electron/cloudSync.ts` + `electron/cloudSyncLogic.ts` (motor, lógica pura
> testeada en `tests/electron/cloudSync.test.ts`), interfaz `SyncProvider`
> (`electron/syncProvider.ts`) y los IPC `cloud:*`. Tramo 3 (Realtime): migración
> `0006_cloud_realtime.sql` + `electron/cloudRealtime.ts`/`cloudRealtimeLogic.ts` (ver
> "Tiempo real" abajo). Tramo 4 (UI): onboarding con elección de modo
> + panel en Settings → Sync + enforcement visual de la exclusión mutua con GitHub Sync (ver
> "Settings UI" abajo). Modo dual: migración `0005_cloud_managed.sql` + Edge Function
> `cloud-keys` + rama managed en `cloudKeys.ts` (ver "Modos de cifrado" abajo).
> **Migración 0006 aplicada al proyecto real (2026-07-12)** y smoke E2E verificado: edición
> local → push → evento `postgres_changes` → pull reactivo en segundos (vs. tick de 5 min).
> De paso se saneó el tracking remoto de migraciones (`supabase migration repair` de 0001-0005,
> que se habían aplicado por SQL Editor): a partir de ahora `supabase db push` funciona directo.
> **Cursor por `seq` (migración `0008_cloud_seq.sql`):** el pull incremental ya no usa
> `updated_at` como cursor sino un número de cambio asignado por el servidor (ver "Modelo de datos"
> y "Pull incremental" abajo) — **aplicada al proyecto real** (verificado 2026-10-25).
> ⚠️ **Orden de despliegue: aplicar la 0008 ANTES de publicar la versión de la app/CLI que la usa** — un cliente nuevo contra un servidor sin la columna recibe 400
> en el pull (error visible, sin pérdida de datos); la 0008 es aditiva y los clientes viejos siguen
> funcionando con ella.
> **Subidas condicionadas (migración `0011_cloud_conditional_upsert.sql`):** RPC
> `cloud_upsert_file` para las filas de nota (ver "Subidas condicionadas" abajo) — **aplicada al
> proyecto real** (verificado 2026-10-25). Solo depende de la 0004 y la 0008.
> ⚠️ Aplicarla **antes** de publicar el cliente que la usa; sin ella el cliente cae al upsert ciego de siempre (sin regresión,
> pero sin la protección).
> **Subida por versión base (migración `0014_cloud_base_seq_upsert.sql`):** RPC
> `cloud_upsert_file_v2` (condición por la `seq` base del fichero, ver "Fusión en tres vías" abajo) —
> **aplicada al proyecto real** (2026-11-03, `supabase db push`). Aditiva: no toca la 0011 (la siguen
> usando el CLI y los clientes anteriores). ⚠️ Aplicarla **antes** de publicar la app que la usa; sin
> ella la app cae a `cloud_upsert_file` (0011) el resto de la sesión — el pull sigue fusionando en tres
> vías, pero las subidas vuelven a decidirse por `updated_at`.
> **Historial de versiones (migraciones `0016_cloud_file_versions.sql` +
> `0017_cloud_file_versions_snapshot.sql`):** **aplicadas al proyecto real el 2026-11-15** y
> `delete-account` redesplegada (versión 4) — ver "Historial de versiones" abajo.
> La suscripción manual de pruebas de Cloud que hubo aquí ya no existe (comprobado 2026-10-19).
> ⚠️ La única fila `provider='manual'` es la **comp del operador**
> (`provider_ref='operator-comp'`, `expired` desde 2026-11-11, ver § 3 "Cuenta del operador"):
> **no borrar** filas `manual` en bloque (se conserva para poder reactivarla).

### Modos de cifrado (managed | e2ee)

- **`managed` (estándar, DEFAULT):** la DEK se genera igual en el cliente, pero se deposita en
  el servidor envuelta por la **KEK del operador** (secret `CLOUD_MANAGED_KEK`, 32 bytes base64,
  solo conocida por la Edge Function `supabase/functions/cloud-keys`; lógica pura en `logic.ts`
  testeada en `tests/supabase/cloud-keys.test.ts`). El usuario no guarda NINGÚN secreto: con
  sesión iniciada el unlock es silencioso y automático. Trade-off honesto (copy de la UI): las
  notas van cifradas en tránsito y en reposo, pero NoteFlow **técnicamente podría** leerlas.
  - `POST cloud-keys/setup` `{dek}` → envuelve e inserta la fila `user_keys` con `mode='managed'`
    (409 si ya hay fila, mismo contrato que el setup e2ee). `POST cloud-keys/unlock` → devuelve
    `{dek}` al dueño de la sesión (404 sin fila; 409 si la fila es e2ee).
    `POST cloud-keys/downgrade` `{dek}` → cambio e2ee → managed (ver bullet de abajo): envuelve
    la DEK que envía el cliente con la KEK del operador y reescribe la fila (404 sin fila; 409
    `already_managed` si ya es managed). **Sin gating por entitlement** (las claves siempre se
    pueden crear/leer, espejo de la RLS de `user_keys`). Se despliega CON verify JWT (default).
  - **Auto-unlock** (`autoUnlockManaged`, single-flight, nunca lanza): se intenta en el boot,
    al pasar a signed-in, desde el tick del autosync y desde la UI (IPC `cloud:auto-unlock`,
    polling de 10 s del panel mientras esté `locked`+managed). **Requisito duro: un usuario
    managed con sesión iniciada jamás ve una pantalla de unlock** (offline → `locked` con
    reintento silencioso). Cache local de la DEK: con `safeStorage` si está disponible; si no,
    simplemente NO se cachea (managed puede re-pedir la DEK al servidor en cada boot).
- **`e2ee` (privado, opt-in):** el flujo original passphrase + recovery code (secciones
  siguientes). El servidor nunca ve la DEK; perder passphrase + recovery = datos irrecuperables.
- **Esquema (migración `0005_cloud_managed.sql`):** columnas de passphrase/recovery de
  `user_keys` pasan a NULLABLE + `mode text not null default 'e2ee'` (default e2ee para que las
  filas preexistentes queden correctas sin backfill) + `dek_managed_ct` (DEK envuelta por la KEK
  del operador, mismo formato de blob sellado) + CHECK `user_keys_mode_coherent` (managed exige
  `dek_managed_ct`; e2ee exige el juego completo passphrase+recovery). RLS sin cambios;
  `dek_managed_ct` lo escribe solo el service role **por convención** (un write directo del
  cliente es inocuo: no conoce la KEK del operador).
- **Upgrade managed → e2ee** (`upgradeCloudKeysToE2ee`, IPC `cloud:upgrade-e2ee`, botón
  "Switch to private mode" del panel): requiere `unlocked`; envuelve la DEK vigente con la nueva
  passphrase + recovery code nuevo y hace PATCH de la fila (`mode='e2ee'`, `dek_managed_ct=NULL`)
  — lo permite la RLS de ownership. La **DEK no cambia** (no se recifra el corpus): las notas ya
  subidas pudieron ser técnicamente accesibles durante el modo managed — se avisa en la UI, no se
  resuelve (rotar la DEK cambiaría todos los `path_key` HMAC → re-upload completo, fuera de
  alcance).
  El PATCH es **condicional** (`user_keys?user_id=eq.<uid>&mode=eq.managed&select=mode`,
  `Prefer: return=representation`): si actualiza 0 filas es que otro dispositivo ya pasó la cuenta a
  e2ee → se guarda `keysMode='e2ee'`, se descarta el recovery code generado (no envuelve nada) y se
  devuelve `errorCode:'already-e2ee'` (la UI lo traduce, `settings.cloud.upgradeAlreadyPrivate`; la
  sesión sigue unlocked porque la DEK no cambia). Evita que un dispositivo con modo obsoleto
  re-envuelva encima e invalide en silencio la passphrase y el recovery code del primero.
- **Refresco del modo** (`refreshKeysMode()`, IPC `cloud:refresh-keys-mode`): `GET
  user_keys?select=mode` best-effort (nunca lanza; sin fila = mismo modelo que el 404 de cloud-keys:
  no-keys + modo null); si cambia, `emitCloudStatusChanged()`. Lo llama el CloudPanel al montarse,
  porque un dispositivo unlocked nunca vuelve a preguntar (`autoUnlockManaged` sale pronto con DEK en
  memoria) y no se enteraría de un cambio de modo hecho en otro dispositivo.
- **Downgrade e2ee → managed** (`downgradeCloudKeysToManaged`, IPC `cloud:downgrade-managed`,
  botón "Switch to standard mode" del panel; decisión de producto 2026-07 — antes no existía
  para no debilitar el cifrado en silencio, ahora existe pero **explícito y confirmado, nunca
  silencioso**): requiere `unlocked` (el cliente envía su DEK vigente a
  `POST cloud-keys/downgrade`, misma confianza que el setup managed); la Edge Function la
  envuelve con la KEK del operador y reescribe la fila vía service role (`mode='managed'`,
  `dek_managed_ct` puesto, y **todas las columnas passphrase/recovery a NULL** — la passphrase y
  el recovery code **dejan de funcionar**, intencionado; el CHECK `user_keys_mode_coherent` de
  la 0005 ya permite ese estado). La DEK tampoco cambia. La UI (CloudPanel) despliega una
  confirmación con un aviso ámbar que lleva las dos advertencias: NoteFlow pasa a poder leer
  técnicamente las notas (incluidas las ya subidas) y los secretos actuales quedan invalidados.
- El estado público (`CloudSyncStatus`) lleva `keysMode: 'managed' | 'e2ee' | null` (null = sin
  fila o aún desconocido); persiste en `settings.cloudSync.keysMode` como cache de arranque.
- **Downgrade desplegado:** la Edge Function `cloud-keys` está redesplegada con la ruta
  `/downgrade` (no hizo falta migración nueva). Un despliegue sin ella respondería 404
  (`not_found`) al botón del panel.

### Jerarquía de claves (implementada en `electron/cloudCrypto.ts`)
- **Master key (DEK)** aleatoria de 256 bits, generada en cliente al activar la nube.
- **KEK** derivada de una **passphrase** del usuario (PBKDF2-SHA256; los wraps NUEVOS usan
  600.000 iteraciones — `DEFAULT_KDF_ITERATIONS` de `cloudCrypto.ts`, OWASP 2023 —, independiente
  del cifrado por nota de `src/lib/cryptoUtils.ts`, que sigue en 310.000. Las iteraciones se guardan
  por fila (`pass_iterations`/`recovery_iterations`) y todo unwrap — escritorio y CLI — deriva con
  el valor ALMACENADO, así que las filas antiguas a 310.000 siguen abriendo; módulo propio
  en `electron/` porque `tsconfig.electron.json` no puede importar de `src/`) que **envuelve**
  la DEK.
- **Recovery code** aleatorio mostrado UNA vez, que también envuelve la DEK (segunda vía de
  acceso). Formato: 6 grupos de 5 chars (`XXXXX-XXXXX-...`), alfabeto de 32 chars sin ambiguos
  (sin 0/O/1/I) → 150 bits de entropía; el input del usuario se normaliza (mayúsculas, sin
  separadores). Perder passphrase + recovery = **datos irrecuperables** — avisar explícitamente
  en UI.
- Las DEK envueltas se guardan en el servidor (tabla `user_keys` de la migración 0004: una fila
  por usuario con `dek_pass_ct`/`pass_salt`/`pass_iterations` + `dek_recovery_ct`/`recovery_salt`/
  `recovery_iterations`) — el servidor nunca ve la DEK. RLS: solo ownership (select/insert/
  update/delete con `auth.uid() = user_id`); las claves deben poder crearse/leerse siempre,
  también sin suscripción activa.
- **Clave por nota desde el día 1**, envuelta por la master key: habilita compartir (re-envolver
  la clave de esa nota para el destinatario) y rotación sin recifrar todo el corpus.
- **Formato de blob sellado** (todas las columnas `*_ct`): `base64url(iv de 12 bytes || AES-256-
  GCM ciphertext+tag)` — IV aleatorio por operación, viaja con el ciphertext.

### Modelo de datos (migraciones `0004_cloud.sql` + `0008_cloud_seq.sql`)
```
files(user_id, path_key, path_ct, content_ct, key_ct, updated_at, deleted, seq,
      PRIMARY KEY (user_id, path_key))
+ índice (user_id, seq) para el pull incremental (0008)
+ índice (user_id, updated_at) de la 0004 (lo siguen usando los clientes anteriores)
```
- `path_key = HMAC-SHA256(subclave de la DEK, relPath)` en base64url — identificador opaco y
  determinista; no filtra títulos/slugs (el relPath actual contiene el título de la nota). La
  subclave HMAC se deriva de la DEK con HKDF (info `'noteflow-cloud-path'`) para no reutilizar
  la DEK cruda en dos usos.
- `path_ct` = relPath cifrado con la clave de la nota (para reconstruir el árbol en un
  dispositivo nuevo).
- `content_ct` = contenido AES-256-GCM (IV aleatorio por escritura).
- `key_ct` = **clave de la nota envuelta por la DEK, duplicada en cada fila**: las filas de una
  misma carpeta de nota comparten la misma clave de nota, pero cada fila lleva su propia copia
  envuelta — la tabla queda auto-contenida (una fila basta para descifrarse) y permite
  re-envolver por nota para compartir/rotar en el futuro.
- `updated_at` **en claro** (solo filtra timing): lo pone el cliente desde el frontmatter y es la
  base de la resolución de conflictos **histórica** con la **carpeta como unidad** (misma regla que el
  pull del GitHub Sync) — desde la 0014 solo rige para ficheros **sin base conocida**; con base decide
  la `seq` (ver "Fusión en tres vías"). **No sirve como cursor** del pull incremental: es la hora de EDICIÓN, no la de
  subida — una fila que llega tarde al servidor (edición offline drenada del journal, reintento,
  segundo dispositivo que sube su corpus viejo al activar Cloud, reloj desfasado) quedaba por debajo
  del cursor de los demás dispositivos y no les llegaba nunca; y como las secciones heredan el
  `updated_at` del ancla, un `note.md` subido después que sus secciones llegaba con un `updated_at`
  IGUAL al cursor y `gt` lo excluía.
- `seq` (0008) = **número de cambio asignado por el servidor**: un trigger `BEFORE INSERT OR UPDATE`
  (`files_assign_seq`, `security definer` + `search_path = ''`, así `authenticated` no necesita
  grants sobre la secuencia `files_change_seq`) le pone SIEMPRE `nextval` e ignora lo que mande el
  cliente. En un upsert de PostgREST se disparan el BEFORE INSERT y el BEFORE UPDATE; la fila queda
  con la seq del UPDATE (huecos: normales). **Orden de commit = orden de seq por usuario:** una
  secuencia sola no lo garantiza (dos transacciones concurrentes pueden commitear al revés y un
  lector que ve la 11 se saltaría la 10 aún no visible), así que antes del `nextval` se toma un
  `pg_advisory_xact_lock` por usuario (`hashtextextended('noteflow.files.seq:' || user_id, 0)`):
  las escrituras de un mismo usuario se serializan hasta el commit; las de usuarios distintos no se
  bloquean. Basta con orden por usuario porque el cursor lo es (RLS). El lock se toma en **dos**
  triggers con la **misma clave** (es reentrante en la transacción):
  - **De sentencia** (`files_lock_user_writes`, `BEFORE INSERT OR UPDATE … FOR EACH STATEMENT`, con
    `auth.uid()` si no es null): se coge **antes de bloquear ninguna fila**. Sin él había
    **deadlock** entre dos escrituras del mismo usuario (reproducido en PG16): en el `PATCH` del
    tombstone Postgres bloquea la fila *antes* de disparar el BEFORE UPDATE de fila, que luego espera
    el advisory lock; mientras, un upsert del mismo usuario ya tiene el lock (desde su BEFORE INSERT
    de fila) y espera esa fila.
  - **De fila** (`files_assign_seq`, con `new.user_id`): cubre escrituras sin JWT (service role).
  Las dos funciones son `security definer` + `search_path = ''` con `EXECUTE` revocado a
  public/anon/authenticated, y la secuencia tiene `revoke all … from public, anon, authenticated`
  (Supabase concede por defecto privilegios sobre las secuencias de `public`; nadie debe poder hacer
  `nextval`/`setval` sobre el cursor). Backfill de la 0008: filas existentes numeradas por
  `(updated_at, path_key)`. Verificado en un Postgres 16 local: upsert, `seq` del cliente ignorada,
  RLS intacta, un segundo escritor del mismo usuario espera al commit del primero y saca una seq
  mayor, y el caso PATCH-tombstone frente a upsert concurrente del mismo usuario ya no hace deadlock
  (sin el trigger de sentencia se reproduce). La 0008 es **aditiva**: los clientes viejos piden
  columnas explícitas y no mandan `seq`, siguen con su cursor por fecha y sus escrituras reciben seq
  igual.
- **RLS con gating por entitlement:** `select` y `delete` solo piden ownership (un usuario cuya
  suscripción caduca sigue pudiendo bajar y borrar sus datos), pero `insert` y `update` exigen
  además fila en `subscriptions` con product `cloud`/`bundle` y `status = 'active'`. Ojo: el
  tombstone (`deleted = true` vía update) también queda gateado — sin suscripción, propagar
  borrados es vía `DELETE` físico.

### Sesión de claves (`electron/cloudKeys.ts`, tramo 2 — implementada)
- `setupCloudKeys(passphrase)`: genera DEK + recovery code, envuelve la DEK con ambas KEKs, sube
  la fila `user_keys` (rechaza si ya existe una — rotación de claves será un flujo explícito
  futuro) y **devuelve el recovery code UNA vez** (jamás se persiste ni se loguea).
- `unlockCloudKeys(secret)`: baja `user_keys` e intenta desenvolver **como passphrase primero**;
  si falla y el input tiene la forma exacta de un recovery code (30 chars normalizados,
  `looksLikeRecoveryCode` en `cloudCrypto.ts` — validado ANTES de derivar, para dar error claro),
  lo intenta como recovery. `lockCloudKeys()` descarta la DEK; estado
  `unlocked | locked | no-keys` (`no-keys` = confirmado que la cuenta no tiene fila `user_keys`).
- **La DEK vive SOLO en memoria del main** — nunca cruza al renderer ni toca disco en claro.
  **Cache de conveniencia (decisión):** la DEK se persiste cifrada con `safeStorage` en
  `settings.cloudSync.encryptedDek` para no pedir la passphrase en cada arranque
  (`initCloudKeys()` la restaura en el boot) — **SOLO si `safeStorage.isEncryptionAvailable()`**;
  jamás con el fallback base64 que se usa para tokens (una master key en base64 en disco anularía
  el E2EE). `lockCloudKeys()` borra también la cache.
- Helper `supabaseRest()` exportado (PostgREST con token fresco por request vía
  `account.getAccessTokenResult()`; sin token lanza un error etiquetado por motivo, ver
  `cloudAccessErrors.ts` en § 2) — lo reutiliza `cloudSync.ts`.

### Sync engine (`electron/cloudSync.ts` + lógica pura en `cloudSyncLogic.ts`, tramo 2 — implementado)
- Mismo modelo "archivo por ruta relativa" que el GitHub Sync. **Regla de conflicto:** desde la 0014,
  **fusión en tres vías por fichero** (base / local / remoto) en cuanto el ancla de la carpeta tiene
  base conocida (ver "Fusión en tres vías"); sin base, la regla histórica compartida con GitHub (la
  carpeta de nota es la unidad; decide el `updated:` del `note.md`). `main.ts` enruta por la
  interfaz **`SyncProvider`** (`electron/syncProvider.ts`, ver `sync.md`); **mutuamente
  excluyentes**: si `cloudSync.enabled`, Cloud tiene prioridad y el loop de GitHub se salta
  (enforcement en Settings UI = tramo 4).
- **Notas solo-locales** (`localOnly: true` en `note.md`, hoy solo la de bienvenida): ni se suben, ni
  se journalan, ni se tombstonean, ni entran en la primera subida del corpus — ver `sync.md` "Notas
  solo-locales" (también el cliente CLI desde 2.12.0).
- **Sin cola de mutaciones:** Postgres soporta upserts concurrentes — el invariante de
  serialización del GitHub Sync es un workaround de la Contents API que aquí no aplica. Las filas de
  nota se suben **condicionadas** (RPC `cloud_upsert_file_v2`, migración 0014, con fallback a
  `cloud_upsert_file`, 0011 — ver "Subidas condicionadas" y "Fusión en tres vías"); los json de
  metadatos de raíz y las subidas **forzadas** van por el upsert directo
  (`POST /rest/v1/files?on_conflict=user_id,path_key` + `Prefer: resolution=merge-duplicates`).
  **Un** reintento ante error de red/5xx en ambos casos.
- **`updated_at` por fila (decisión):** `note.md` → su propio `updated:` del frontmatter; los
  `.md` de sección → el `updated:` del **ancla de su carpeta** (leído de disco al pushear — así
  todas las filas de una versión de la nota llevan el mismo sello, que es lo que permite a la regla
  de secciones sueltas reconocer "misma versión"); los json de metadatos de raíz → momento de
  escritura. Fallback: momento de escritura. Ojo: los tombstones (`PATCH deleted=true`) ponen
  `updated_at = ahora`.
- **Clave de nota por carpeta:** cache en memoria `dir → noteKey`, sembrada por los pulls y
  poblada bajo demanda (GET del `key_ct` del ancla remota y unwrap; si la nota es nueva, clave
  fresca). Los metadatos de raíz usan clave propia por fila.
- **Deletes = tombstones (decisión):** `PATCH deleted=true, content_ct=''` (el `path_ct`/`key_ct`
  se conservan) para que otros dispositivos se enteren en su pull incremental — **no hay borrado
  por ausencia** (el pull incremental no ve filas "que faltan"). El borrado local aplica la regla
  de seguridad de siempre (`updated <= lastSync`) **más el guard del journal** (abajo). Sin
  entitlement, RLS bloquea el UPDATE → fallback a `DELETE` físico (la fila desaparece sin
  notificar a otros dispositivos — asumido: sin suscripción tampoco pueden pushear). Ese fallback
  solo ocurre con la entitlement **verificada** — obtenida por un fetch en ESTA ejecución — a
  `false` (o verificada a `true` y un 403 por estar obsoleta): con entitlements **desconocidas**
  (`!entitlementsKnown`, p. ej. boot offline) **o solo cacheadas** (`areEntitlementsFromCache()`, la
  cache puede ser vieja) se intenta el tombstone y, si RLS lo rechaza, se **lanza** en vez de borrar
  físicamente — la op sigue en el journal y se reintenta cuando se verifiquen. Decisión pura en
  dos pasos `planRemoteDelete({entitled, verified, patchStatus?})` (`cloudSyncLogic.ts`,
  `'tombstone' | 'delete' | 'defer' | 'done' | 'fail'`), testeada en
  `tests/electron/cloudSync.test.ts` (invariante: nunca `'delete'` sin verificar). Ojo: el
  tombstone lleva `updated_at = ahora` (hora del borrado), no el `updated` de la nota.
  - **Borrar una nota entera** (`scheduleDeleteDir` → `deleteRemoteDirNow`) necesita las filas de
    la carpeta, pero `path_key` es opaco: `listRemotePaths` lista **todas** las filas vivas
    (`select=path_key,path_ct,key_ct,seq&deleted=eq.false`), descifra rutas y filtra por `<dir>/`.
    El listado va **paginado por keyset sobre `seq`** (`collectSeqPages`, puro en
    `cloudSyncLogic.ts`, el mismo bucle que el pull; espejo en el CLI): antes era un único GET y
    PostgREST lo corta a **1.000 filas** (max-rows de Supabase) → si las filas de la nota quedaban
    fuera, no se tombstoneaba nada, el `deleteDir` se daba por completado y la nota **resucitaba**
    en los demás dispositivos (reproducido en vivo). Cualquier página que falle lanza → el
    `deleteDir` sigue en el journal y se reintenta; nunca se borra a medias dando el journal por
    bueno.
  - **Guard del journal (borrado remoto vs edición local sin subir):** si llega el tombstone del
    **ancla** y hay algún `upsert` pendiente bajo `<dir>/` (`shouldDeletionRuleSkipDir`, el mismo
    guard que la regla de borrado del pull de GitHub), **no** se borra la carpeta. Sin él se perdían
    ediciones (reproducido en vivo): B edita N y su subida falla (queda en el journal); B sube otra
    nota M y `lastSync` pasa por encima del `updated` de N; A borra N; el pull de B ve
    `updated(N) <= lastSync` → `rmSync`, y el reintento del journal **descarta** el upsert porque el
    fichero ya no existe. Lo mismo dentro del debounce de 5 s (el upsert se apunta en el journal al
    **armar** el timer). Además se **resucita la nota a propósito**: `requeueDirForUpload` re-encola
    **todos** los `.md` de la carpeta (debounce + journal, como el catch-up) con subida **forzada**
    (`force` en el op del journal — el tombstone es más nuevo que la edición local por diseño y una
    subida condicionada se rechazaría), no solo el pendiente —
    si solo se re-subiera el fichero pendiente, el resto de secciones seguiría tombstoneado y los
    demás dispositivos recibirían un ancla sin sus secciones (el editor las recrearía vacías). Gana
    la edición local, que es lo que promete `shouldApplyRemoteDeletion` ("newer local edits win").
    El tombstone de una **sección suelta** se salta igual si hay un upsert pendiente de **ese**
    fichero (`hasPendingUpsert`, `syncState.ts`): su `updated_at` es la hora del borrado, así que
    `shouldApplyRemoteSection` lo dejaría pasar siempre; si el tombstone es más nuevo que la versión
    local, ese upsert se marca `force` (si no, la subida condicionada lo rechazaría).
- **Pull incremental por `seq` (0008):** `GET files?select=…,seq&order=seq.asc&seq=gt.<n>&limit=1000`
  con **paginación keyset** (siguiente página desde la última `seq` vista, hasta una página corta) —
  no por offset/`Range`, que se desplaza si se escriben filas a mitad del pull. **Dos marcas
  (decisión):** `pullSeq` = watermark de la máxima `seq` reconciliada y `lastSync` = hora de pared
  del último pull (regla de borrado + UI). Tres modos (`planPullQuery`, puro):
  - `pullSeq` definido → incremental `seq > pullSeq`, **con** tombstones.
  - sin `pullSeq` pero con `pullCursor` (legado, cursor por `updated_at` de versiones anteriores) o
    `lastSync` → **reconciliación completa una vez** desde seq 0 **con** tombstones: recupera lo que
    el cursor viejo se saltó (las reglas de conflicto deciden qué se aplica).
  - sin nada (primer sync) → completa con `deleted=eq.false` (sin `lastSync` no hay nada local que un
    tombstone pueda borrar con seguridad).
  El nuevo watermark es `nextPullSeq(pullSeq, rows)` = máxima `seq` de **todas** las filas de la
  consulta incremental (también las que fallan; esperar por ellas re-bajaría siempre la cola),
  empezando en 0. Tras el primer pull por seq se borra `pullCursor` de los ajustes. Las rutas
  descifradas se sanean (`isSafeCloudRelPath`) antes de tocar disco. Las propias escrituras vuelven
  en el siguiente pull (tienen seq nueva): son no-ops porque el ancla no es más nueva y las secciones
  idénticas no se reescriben.
  - **Retry set de aplicados fallidos (`settings.cloudSync.pullRetry`):** antes el watermark pasaba
    por encima de una carpeta que fallaba al escribirse (antivirus bloqueando un fichero: `note.md`
    escrito con el `updated` nuevo, la sección con el contenido viejo, nunca reintentado — y la
    siguiente edición local re-subía la sección vieja) y `syncError` se limpiaba. Ahora cada fallo se
    apunta en `pullRetry` (path_key → `{relPath?, attempts}`) en el **mismo** `patchSettings` que
    avanza `pullSeq` (atómico): fallo de carpeta → los path_keys de **todas** las filas del grupo +
    las traídas para ella (ancla buscada, secciones listadas); fallo de un json de metadatos → esa
    fila; fila que no descifra → su path_key sin `relPath`. Al empezar cada pull se re-piden por
    `path_key=in.(…)` (trozos de ≤100, `CLOUD_PULL_COLUMNS`) y se mezclan en el lote
    (`mergeRetryRows`: dedupe por path_key, gana la consulta incremental); si esa petición falla, el
    pull aborta sin persistir nada (como `PullAbortError`). El set siguiente se construye solo con
    los fallos de este pull (`nextPullRetry`, puro): lo que se aplicó o ya no existe en el servidor
    sale; las indescifrables se abandonan tras **5** intentos (corrupción permanente no debe dejar el
    error para siempre) y las que fallan al aplicarse tras **50** (`PULL_RETRY_MAX_APPLY_ATTEMPTS`,
    horas de pulls: da tiempo a que se libere un bloqueo transitorio, pero un error local permanente
    — `ENAMETOOLONG`, `EACCES` — no bloquea el espejo a GitHub ni deja el error para siempre); lo
    abandonado se loguea solo como recuento (`countDroppedRetries`); las de ruta insegura nunca entran.
    ⚠️ **Residual del tope de 50:** tras abandonar, una carpeta que quedó **a medio aplicar** (ancla
    nueva escrita, secciones viejas, sus upserts marcados stale) ya no se reintenta ni muestra error:
    solo queda el `console.warn` con el recuento. Una edición local posterior de esa nota re-registra
    los ops (quita el stale) y sube la carpeta **mezclada** (secciones viejas con el `updated` nuevo,
    aceptada por el servidor). Asumido: requiere un fallo de disco persistente durante horas sobre
    esa carpeta concreta. Un pull con errores **deja `syncError`
    puesto**, y `getCloudSyncStatus().error` = `syncError ?? (pullRetry no vacío ? "Some remote
    changes could not be applied on this device; they will be retried.")`, así que un push posterior
    que limpie `syncError` no lo esconde. `initialPullStatus` pasa igualmente a `'ok'` (si no, los
    pushes quedarían bloqueados para siempre). `hasPendingPullRetries()` lo expone: el espejo a
    GitHub (`sync:mirror-to-github`) se niega mientras haya reintentos pendientes (el disco no tiene
    esas filas). El CLI lo replica en `cliCloud.pullRetry`. (El listado de borrados ya pagina, ver
    "Deletes".)
- **Subidas condicionadas (migración `0011_cloud_conditional_upsert.sql`).** Antes el upsert
  (`merge-duplicates`) escribía aunque el servidor tuviera una versión más nueva (o un tombstone) que
  este dispositivo nunca vio: una subida del journal drenada tarde, o el **catch-up del primer sync de
  un segundo dispositivo** (sube su corpus entero), pisaba ediciones o borrados más recientes de otro
  dispositivo — en la prueba en vivo, el corpus inicial de B resucitó 2 s después una nota que A
  acababa de borrar.
  - **Servidor:** RPC `public.cloud_upsert_file(p_path_key, p_path_ct, p_content_ct, p_key_ct,
    p_updated_at, p_anchor_key default null) returns boolean`, `security invoker` (rige la RLS de
    `files`: sin entitlement → 403 igual que antes), `search_path = ''`. Toma primero el **mismo**
    advisory lock por usuario que la 0008 (comprobación + escritura atómicas frente a cualquier otra
    escritura del usuario, sin deadlocks); `newest = max(updated_at)` de las filas del usuario con
    `path_key` = la fila o `p_anchor_key` (**tombstones incluidos**: su `updated_at` es la hora del
    borrado); si `newest > p_updated_at` → `false` sin escribir; si no, upsert con `deleted = false` →
    `true`. **Los empates se aceptan** (re-subir la misma versión es idempotente).
  - **Desde la 0014 es el fallback:** `uploadFileRow` prueba primero `cloud_upsert_file_v2` (condición
    por la `seq` base, ver "Fusión en tres vías"); solo si el servidor no la tiene (404/`PGRST202`) usa
    esta RPC el resto de la sesión. Lo que sigue describe ese camino (y el del CLI, que sigue aquí).
  - **Cliente (`uploadFileRow`):** las filas `<dir>/note.md` y `<dir>/<sec>.md` van por
    `POST /rest/v1/rpc/cloud_upsert_file` (una sección pasa como `p_anchor_key` el HMAC de
    `<dir>/note.md`); `classifyConditionalUpsert` (puro) traduce la respuesta: `true` → subida,
    `false` → **stale**, 404/`PGRST202` → el servidor aún no tiene la 0011 → **fallback** al upsert
    directo (se loguea una vez; sin regresión respecto a antes), 403 → error de suscripción +
    `entitlementBlocked` como siempre. Los json de metadatos de raíz (sin versión) y las subidas
    forzadas siguen con el upsert directo.
  - **Stale (`SyncJournalOp.stale`, `syncState.ts`):** el servidor ya tiene una versión más nueva de
    la carpeta. No es error (sin `syncError`, 0 ficheros en la actividad, `lastSync` no se mueve): el
    op `upsert` **se queda** en el journal marcado `stale` (`journalMarkStale` — solo marca un op que
    exista, nunca lo recrea), porque sigue siendo una edición local que el servidor no tiene y los
    guards de borrado deben seguir viéndola. `retrySyncJournal` **se salta** los ops stale (re-enviar
    se rechazaría otra vez); los **resuelve el pull** (abajo). Una nueva edición local re-registra el
    op y le quita el `stale`.
  - **Force (`SyncJournalOp.force`):** subida incondicional para la resurrección intencionada
    (`requeueDirForUpload`, tombstone de sección más nuevo que una edición pendiente). Se guarda en
    el op del journal y el timer lo lee **al disparar**, así que sobrevive a re-armados y a fallos
    (el drain lo reintenta forzado); un re-registro normal no lo quita; desaparece al completarse.
    GitHub ignora `force`; `stale` lo usa con su propia regla (subida condicionada de tres vías contra
    su caché de shas, también en borrados de sección — ver `sync.md` "Subida condicionada (QA B3)").
  - **El pull resuelve las subidas pendientes:** cuando el pull deja una ruta con el contenido del
    servidor (la escribe, o el disco ya era idéntico) **cancela el timer armado** de esa ruta y
    **completa** su `upsert` pendiente (`settlePathUpload` — arregla también "timer armado con un
    contenido que un pull más nuevo ya había adelantado"). Cuando aplica un ancla remota **entera**
    (remota estrictamente más nueva ⇒ LWW: la carpeta local pierde, pero si tenía una edición
    pendiente distinta se conserva antes como **copia de conflicto**, ver abajo) pide además, en la misma
    petición `fetchRemoteRows`, las secciones listadas que tengan un upsert pendiente (stale o no)
    aunque existan en disco, las escribe y completa+cancela todos los upserts/timers bajo la carpeta
    (`settleDirUploads`). **Antes de la primera escritura** marca `stale` todos los upserts pendientes
    bajo la carpeta y cancela sus timers (`journalMarkDirStale`, persistido): si el aplicado falla a
    medias (ancla nueva escrita, una sección no), un upsert vivo de esa sección se drenaría con el
    contenido perdedor y el `updated` del ancla remota recién escrita — un empate que el servidor
    acepta — y pisaría la sección nueva del servidor; marcados stale, el drain los salta y el
    reintento de la carpeta (retry set) los resuelve.
  - **Ancla tombstone con subidas pendientes** (`planAnchorTombstone`, puro): si **alguna** es no
    stale → guard de siempre (se conserva la nota y se re-sube **forzada**); si **todas** son stale
    **y** el `updated` local no es posterior al borrado (`localUpdatedMs <= updated_at` del
    tombstone, que es la hora del borrado) → el servidor ya dijo que la versión local perdió contra
    una más nueva, que ahora está borrada: se completan los ops y se **borra en local** (LWW, sin la
    regla `updated <= lastSync` — la copia local es una versión que se sabe perdida; resucitarla
    revertiría un borrado con contenido que el servidor rechazó). **Antes del `rmSync`** su contenido
    pendiente se conserva como **copia de conflicto** (nota nueva, ver abajo): la nota original se
    borra igualmente, pero la edición local no desaparece. Si el `updated` local es
    **posterior** al borrado, o desconocido → se conserva y se re-sube forzada como en el caso
    anterior: el journal **no ve todas las ediciones** — las hechas con Cloud desactivado o desde
    el CLI no se apuntan nunca (las hechas con la **puerta de push cerrada** — antes del primer pull
    de cada arranque, claves bloqueadas — **sí** se apuntan desde la corrección de las copias de
    conflicto, ver "Gate de push"), y sin esta comprobación un borrado más antiguo las eliminaría (D con op
    stale, edición en T5 con las claves bloqueadas, otro dispositivo borra en T4 < T5 → al
    desbloquear se perdería T5). Sin pendientes → regla de borrado de siempre.
  - **Copias de conflicto (QA "B2").** (Lo que sigue es el camino de las carpetas **sin base de ancla**
    — ramas wholesale / por secciones —, el tombstone `'lost'` y el ancla cifrada/ilegible. Con base, el
    pull decide por fichero y una sección que cambiaron los dos **se fusiona por líneas dentro de la
    nota** (sin copia, ver "Fusión de líneas de una sección"); la copia de solo esas secciones queda
    como red de seguridad (nota cifrada, fusión fallida) y reutiliza `writeConflictCopy`, el aviso y el
    dedupe por `conflictCopied`.) Sin ellas, una edición hecha **sin conexión** se perdía en
    silencio en todas partes: A edita X offline (el upsert queda en el journal), B edita X y llega
    al servidor; al reconectar, el pull de A ve el ancla remota estrictamente más nueva → rama
    wholesale → sobrescribe la carpeta y `journalMarkDirStale` + `settleDirUploads` tiran los
    upserts de A (igual el tombstone `'lost'` hacía `rmSync`). Ahora, **antes de sobrescribir**
    (rama wholesale, solo si la carpeta local existe — después de traer `toFetch` y antes del
    marcado stale; y en la rama **por secciones** — ancla no aplicada —, antes de escribir una
    sección remota que pasa `shouldApplyRemoteSection` sobre un fichero con upsert pendiente: ahí
    `planConflictCopy` se evalúa **solo** sobre los ficheros que se van a sobrescribir, con el mapa
    del servidor limitado a esas filas, para que un `note.md` pendiente que no se toca no cuente
    como "difiere"; contenido idéntico = el eco de la propia subida → sin copia; si hay copia se
    marca la carpeta entera, así que cuando llegue el ancla la rama wholesale no hace otra)
    **o de borrar** (tombstone `'lost'`, antes del `rmSync`), `preserveConflictCopy`
    (`cloudSync.ts`) mira los upserts pendientes bajo `<dir>/` (stale o no) **sin** el flag
    `conflictCopied` (`conflictCopyCandidates`, `syncState.ts`) y decide con `planConflictCopy`
    (puro, `cloudSyncLogic.ts`): hace falta copia si alguna ruta pendiente existe en local y
    difiere de lo que dejará el servidor (ancla remota + filas del grupo + secciones traídas;
    tombstone/ausente = null; en el tombstone todo es null). El `note.md` se compara **sin la
    línea `updated:`** (siempre difiere); las secciones byte a byte. Notas **cifradas**: solo hay
    ancla y re-cifrar cambia iv/ciphertext, así que casi siempre se copia aunque el texto sea el
    mismo — asumido y seguro (main no puede descifrar). La copia (`buildConflictCopy`, puro) es la
    **carpeta local entera** con `id` nuevo (8 chars, `newNoteId`), `title` = `"<título>
    (conflict copy YYYY-MM-DD HH:mm)"` (hora local; sufijo localizado en `electron/i18n.ts`
    `sync.conflictCopy`, inyectado desde `main.ts` con `setConflictCopyLabel`) y `updated` = ahora;
    todo lo demás del frontmatter se conserva (grupo, carpeta, tags, `sections[].file`, bloque
    `encryption` — la copia de una nota cifrada sigue cifrada con la misma contraseña) y las
    secciones se copian con el mismo nombre. Dir = `<slug>-<id>` con la regla de `noteDirname`
    (espejo en `noteFormat.ts` de `src/lib/noteUtils.ts` y del CLI). Se escribe (`mkdirSync` no
    recursivo; si falla a medias se borra lo creado y **se lanza** → catch por carpeta → retry set:
    la carpeta original **no** se toca en ese pull), se marcan los ops con `conflictCopied`
    (`journalMarkDirConflictCopied`, persistido) y se sube por el camino normal
    (`schedulePushUnguarded`: condicionada, journaled, clave de nota fresca — unguarded porque el
    primer pull del arranque corre con la puerta de push cerrada). Su dir va a `updatedFiles`
    (renderer + índice de IA) y cuenta en `pulled`/`filesDown`; después el pull sigue exactamente
    como antes. **Dedupe:** si el aplicado falla a medias, el reintento vuelve a la rama wholesale
    con los mismos ops pendientes, pero ya marcados `conflictCopied` → sin segunda copia; un
    re-registro (`journalRecord`, nueva edición local) quita el flag. El GitHub Sync usa el mismo
    flag para el dedupe de sus propias copias. La escritura de la copia en disco
    (`writeConflictCopy`) y el tipo del aviso viven en `electron/conflictCopy.ts`, compartidos con
    GitHub; `preserveConflictCopy` (decisión + journal + subida + aviso) sigue en `cloudSync.ts`.
    **Aviso en la UI:** `CloudSyncStatus.conflictCopies` (`{count, titles, at}`, solo en memoria
    de la sesión, acumulado entre pulls hasta descartarlo) → `ActiveSyncStatus.conflictCopies` (de
    nivel superior: es el aviso del backend activo, el mismo campo para GitHub)
    → punto ámbar en el botón de sync del titlebar + bloque en su tarjeta con los títulos y botón
    *Dismiss* (IPC `sync:dismiss-conflict-copies`, que limpia el aviso de los dos backends; antes
    `cloud:dismiss-conflict-copies`); se limpia también al cambiar de cuenta
    (`resetCloudSyncState`) y al desactivar Cloud. Logs: solo recuentos.
    **Requisito: la edición tiene que estar en el journal.** Antes, con la puerta de push cerrada
    (`initialPullStatus !== 'ok'`: arranque offline, claves managed que no desbloquean offline,
    claves e2ee bloqueadas, cuenta recién cambiada) `schedulePush` volvía **sin apuntar nada** → el
    primer pull sobrescribía esas ediciones sin copia (B2 otra vez). Ahora `planLocalPush` (puro)
    decide `'ignore'` (Cloud desactivado/no configurado — sin cambios) · `'journal'` (puerta
    cerrada: `journalRecord` del upsert **sin timer**, tras `ensureStateOwner`) · `'push'`;
    `pushPathsNow` (imports, tools del chat) hace lo mismo. No se sube nada antes del primer pull
    OK: `retrySyncJournal` ya retorna si `initialPullStatus !== 'ok'`; tras el pull,
    `flushPendingLocalChanges` + el drain los suben. Descartada a propósito la heurística "`updated`
    local > `lastSync` ⇒ candidata": daría copias espurias cuando otro dispositivo edita encima de
    una edición propia ya subida. **CLI** (`cloudPullNow`):
    mismo espejo en la rama wholesale (carpetas sin base de ancla; con base, la rama de tres vías del
    CLI) con `pendingUpserts` (mismas reglas y helpers; idioma según
    `settings.language`), sube la copia con `cloudPushFile` (lo que no llega queda en
    `pendingUpserts` para `noteflow push`) e imprime `Conflict: local changes kept as "…"` (en la rama
    de tres vías, una sección fusionada con marcas imprime en su lugar `Merged with conflicts: "…" —
    both versions kept, look for the ⚠️ markers`); su
    tombstone siempre conserva con subidas pendientes, así que no necesita copia. Dedupe del CLI: al
    crear la copia la carpeta pasa a `reconciledDirs` (sus pendientes salen de `pendingUpserts` en la
    escritura final aunque el aplicado falle); **residual:** un CLI matado antes de esa escritura
    copia otra vez en la siguiente ejecución. Tests: `tests/electron/cloudConflictCopy.test.ts`,
    `tests/electron/syncState.test.ts`, `tests/cli/conflictCopy.test.ts`.
    **Residuales (asumidos / fuera de alcance):**
    - Las ediciones hechas con **Cloud desactivado**, o por el **CLI con la app cerrada**, no las
      apunta el journal de la app → no son candidatas.
    - `noteflow cloud pull` ejecutado mientras la app tiene una edición offline en **su** journal
      (mismo dir de notas): el CLI solo conoce sus propios `pendingUpserts`. En carpetas con base del
      CLI se protege igual (el fichero difiere de la base del CLI → cambio local: se conserva y se
      sube, o fusión por líneas si el remoto también cambió; salvo que lo local sea exactamente lo último
      que reconcilió la app, sin op suya pendiente: "Base adoptada de la app (Cloud)"); sin base del CLI, la regla LWW de antes la puede
      sobrescribir sin copia.
    - La comparación del ancla es **textual** (sin `updated:`): otro cliente que formatee el YAML de
      otra manera produce una copia espuria (segura).
    - La copia conserva `favorited`/`expiresAt` y el contenido con alarmas → las alarmas pueden
      sonar dos veces (original + copia).
    - El **GitHub Sync** tiene su propia regla desde QA B3 (subida condicionada de tres vías +
      camino de conflicto del pull, con las mismas copias y el mismo aviso): residuales en `sync.md`
      "Subida condicionada (QA B3)".
    - ~~El caso simétrico (edición local pendiente más nueva que una versión remota nunca vista → LWW
      sin copia)~~ — **resuelto con la fusión en tres vías** (reproducido en producción el 2026-11-03:
      portátil offline editó una sección, el PC había editado otras dos el finde, y el catch-up subió la
      carpeta entera pisándolas). Solo persiste para carpetas **sin base de ancla** (transición, ver los
      residuales de "Fusión en tres vías").
    - Sin `note.md` local no se copia (no es una nota legible).
  - **Orden del ciclo (`runCloudSyncCycleOnce`, `main.ts`):** desbloqueo → si hay mutaciones en vuelo
    se salta el ciclo → **pull → broadcast del resultado (`notes-updated`) → drain del journal** →
    broadcast de estado (antes drenaba primero: una subida vieja del journal pisaba a ciegas). El
    resultado del pull se emite **antes** del drain para que un editor abierto recargue la versión
    traída cuanto antes (el drain puede tardar, y mientras el editor podría guardar encima el
    contenido viejo). Los guards del journal del pull (`shouldPullSkipDir`/`File`,
    guard de borrado) mantienen a salvo lo pendiente.
    **Quién lo corre:** Realtime (cada evento y cada re-join), el tick de 5 min, el pull de
    resolución de stale **y el sync manual** (botón de la titlebar → `sync:pull-active`, "Sync now"
    del panel → `cloud:pull`; los dos en `cloudManualSync`) — todos por el **mismo runner
    single-flight** (`createCoalescedRunner`, `electron/syncCycle.ts`, puro y testeado): un ciclo
    pedido mientras corre otro encola **uno** más (las peticiones se funden) y cada llamante espera al
    ciclo que **empezó después** de su petición, así el manual nunca devuelve el resultado de un pull
    ya en marcha ni solapa dos pulls. Antes el manual solo hacía `pullNotes` (sin drain, y en paralelo
    al ciclo): lo pendiente de subir esperaba al tick y la UI decía "Synced" porque el pull OK limpia
    `syncError` (QA 2026-11-11). El ciclo **manual** difiere en tres cosas: con las claves aún
    bloqueadas tras el auto-unlock **pulla igualmente** (el pull devuelve "Cloud keys are locked", que
    es lo que el usuario que pulsó necesita ver; el drain es no-op); con mutaciones en vuelo **espera**
    a que aterricen (`waitUntil`, hasta 15 s, `MANUAL_SYNC_SETTLE_TIMEOUT_MS`) en vez de saltarse el
    ciclo (si no aterrizan, devuelve un resultado vacío y el estado las muestra como pendientes); y su
    broadcast de notas es el manual (recarga completa si no se bajó nada — `broadcastPulledNotes`).
    Los guards de entitlement (`entitlementBlocked`) y de pull inicial siguen dentro de
    `retrySyncJournal`.
    **Estado "sin subir":** `CloudSyncStatus.pendingChanges` = entradas del journal (menos las que
    tienen timer de debounce vivo; `countPendingChanges` en `syncState.ts`). Un pull OK limpia
    `syncError` pero no esto, así que la titlebar muestra **"Not uploaded"** y el panel "N local changes
    not uploaded yet" hasta que el journal drena (ver `sync.md` § botón de sync).
  - **Metadatos con edición local pendiente** (necesario ahora que el pull va antes del drain;
    `planMetadataPull`, puro): `groups.json`/`folders.json`/`templates.json`/`snippets.json` → se escribe la
    **unión por `id` prefiriendo lo local** (`mergeMetadataById`) y se re-arma la subida con ella;
    `note-order.json`, `section-colors.json`, `ui-settings.json` → se salta lo remoto (gana lo local,
    el drain lo sube). **Solo con un `lastSync` previo:** en el primer pull de un dispositivo o
    cuenta el pendiente se ignora (`metadataPendingForPull`) y rige la regla del primer pull (ver
    "Gate de push").
  - **Casos residuales (asumidos):** un op stale cuya versión más nueva en el servidor es un tombstone
    que el pull ya no aplicará (llegó en un pull anterior, o el primer sync no trae tombstones) se
    queda en el journal: la nota sigue solo en local y una nueva edición la re-sube (con `updated`
    más nuevo → aceptada, resucita). Pasa sobre todo con el corpus de un segundo dispositivo que aún
    tenía notas borradas en otro sitio: ya **no** las resucita en remoto, pero tampoco las borra en
    local. El CLI no aplica `force` al tombstone de una **sección** con subida pendiente (se salta y
    `noteflow push` la re-sube condicionada, puede quedar stale) — solo a la re-subida de una carpeta
    conservada (`cliCloud.forceUpserts`).
- **Fusión en tres vías por fichero (bases + migración `0014_cloud_base_seq_upsert.sql`).** El bug
  (reproducido en producción el 2026-11-03, se perdieron ediciones): la resolución era LWW por carpeta
  comparando solo el `updated:` del `note.md`, sin noción de "versión sobre la que se hizo la edición
  local". Portátil sincronizado el viernes; el finde el PC edita dos secciones; el lunes el portátil
  arranca **sin conexión** y edita otra sección (`updated` = lunes, upsert en el journal). Al volver la
  red el pull veía el ancla remota (domingo) no más nueva → no aplicaba nada (ni las secciones:
  `shouldApplyRemoteSection` = remota ≥ local, falso); el catch-up re-encolaba **todos** los `.md` de
  la carpeta y la subida condicionada de la 0011 los aceptaba por más nuevos → las secciones del PC
  quedaban pisadas en Cloud y el PC se bajaba la versión vieja, sin copia. Diseño (lógica pura en
  `cloudSyncLogic.ts`, testeada en `tests/electron/cloudThreeWay.test.ts`, incluido un **escenario
  simulado** contra un servidor en memoria con la semántica de la 0014):
  - **Base por fichero** (`SyncState.bases[relPath] = {seq, hash}`, `syncState.ts`; persistida en
    `userData/cloud-sync-state.json` junto al journal — se omite del JSON mientras está vacía, así el
    `sync-state.json` de GitHub no cambia de forma; un cambio de cuenta la tira con el resto del estado,
    `resetCloudSyncState` → `emptySyncState()`): la **`seq` del servidor** de la fila que este
    dispositivo reconcilió por última vez + `hashForBase` (sha-256; el `note.md` **sin la línea
    `updated:`** ni los sellos `updated` por sección — ver `note-format.md` "`updated` por sección" —,
    las secciones byte a byte). Se actualiza cuando el pull **escribe** una fila remota o
    comprueba que el disco **ya es idéntico** (`recordPulledBase`, también en las ramas históricas
    wholesale/por secciones y con el ancla idéntica — así se van creando las bases), cuando una subida es
    **aceptada** por la v2 (seq devuelta + hash de lo subido; `recordUploadedBase`), y se **borra** al
    aplicar un tombstone, al borrar la carpeta (`dropCloudBasesUnder`: tombstone del ancla aplicado o de
    una carpeta que ya no existe en local, `deleteDir` completado) o tras una subida que no devuelve seq
    (0011 de fallback, upsert directo/forzado — el siguiente pull la re-establece con el eco). Hash `''`
    (`TOMBSTONE_BASE_HASH`) = tombstone remoto sobre el que se conserva una edición local.
  - **Servidor (0014):** `public.cloud_upsert_file_v2(p_path_key, p_path_ct, p_content_ct, p_key_ct,
    p_updated_at, p_base_seq bigint default null, p_anchor_key default null) returns bigint`, `security
    invoker` (RLS de `files`: sin entitlement → 403), `search_path = ''`, el **mismo** advisory lock por
    usuario que 0008/0011, `EXECUTE` revocado a public/anon y concedido a authenticated. Con
    `p_base_seq` → escribe solo si la fila actual de `p_path_key` (**tombstone incluido**) no existe o
    su `seq = p_base_seq`; con `null` → la regla de la 0011 (`updated_at` de la fila y del ancla). Devuelve
    la `seq` asignada por el trigger (`returning seq`) o **`null` si es stale**. Aditiva: la 0011 no se
    toca. **Aplicada al proyecto real el 2026-11-03.**
  - **Cliente — subida (`uploadFileRow`):** filas de nota no forzadas → v2 con `p_base_seq =
    bases[relPath]?.seq ?? null` (`classifyBaseUpsert`: número → subida + nueva base; `null` → `stale`,
    como siempre: op `stale` en el journal, lo resuelve el pull; 403/error igual que antes; 404/`PGRST202`
    → fallback a la 0011 **el resto de la sesión**, aviso una vez). Forzadas y json de metadatos: sin
    cambios (upsert directo).
  - **Cliente — catch-up (`flushPendingLocalChanges` → `filesNeedingCatchUp`):** un fichero con base
    se encola **solo si su hash difiere de la base** (ignorando la puerta por `updated` de la carpeta);
    sin base, la puerta histórica (`updated` > `lastSync` previo, o primer sync).
  - **Cliente — pull (`reconcileDirThreeWay` → `planThreeWayDir`, puro):** rama nueva por carpeta, que
    **sustituye** a las ramas wholesale y por secciones cuando la carpeta existe en local y su
    `<dir>/note.md` tiene base. Va **después** del tombstone del ancla (sigue con la lógica histórica:
    guard del journal, `planAnchorTombstone`, copia/resurrección) y del caso "carpeta local
    inexistente" (nota nueva → rama wholesale histórica, que ya registra las bases). Pasos:
    1. **Antes de escribir nada** pide (`fetchRemoteRows`, una petición; fallo → `PullAbortError`) las
       secciones que lista el ancla remota del lote que no vienen en él y faltan en disco (o están
       pendientes aquí sin base); sus filas van a `fetchedForDir` (retry set) como en la wholesale.
    2. **Síncrono desde aquí** (ninguna subida, timer ni guardado se intercala): lee la carpeta local
       entera y planifica. Por cada fila remota de sección (`planFileReconcile`): sin base → la regla
       histórica por sección (`planLegacySection`: decide el `updated` del ancla, pendiente → copia),
       **salvo** si el fichero no existe aquí (y no hay borrado pendiente) → **apply** siempre: no hay
       nada local que perder (típicamente una sección añadida en el otro dispositivo; saltarla por
       `updated` dejaba el ancla listándola sin fichero → el editor la recreaba vacía y la subía en blanco);
       eco de una **versión propia** (`inFlightHashes`, que el motor rellena con `ownEchoHashes`: ver
       "Versiones propias en el pull" abajo) → se adopta como base, nunca conflicto con un guardado
       local posterior;
       `seq < base.seq` → **outdated** (una subida propia ya fue más allá mientras corría el pull: se
       ignora); `seq = base.seq` → **keep** (el remoto no cambió; si lo local cambió se sube con esa base
       — se re-encola si su op es `stale`, que el drain se salta, o si no tiene op); `localChanged` =
       hash local ≠ base **o** upsert pendiente; sin cambio local → **apply** (escribir/borrar, base,
       `settlePathUpload`); mismo contenido → **adopt** (base + settle); tombstone sobre cambio local →
       **keep-local** (base = seq del tombstone con hash `''`, re-subida; **forzada** si el tombstone es
       más nuevo que la versión local, como antes — así también funciona contra un servidor sin 0014);
       distinto → **conflicto** → **fusión de líneas** (`mergeSectionText`, ver "Fusión de líneas de una
       sección" abajo; también para el conflicto de la regla histórica sin base de sección,
       `planLegacySection`): se escribe el resultado, la base pasa a `{seq remota, hash(remota)}` (y se
       guarda su contenido), la sección va a `upload` (re-subida sobre la seq remota; quita `stale`) y a
       las conservadas (sigue listada; el ancla lleva el `updated` local si es posterior); si tiene
       bloques de conflicto va a `plan.conflictMarkerSections`. Si el resultado es idéntico a la remota
       → como *apply* (settle). **Red de seguridad:** nota cifrada (`encryption:` en el ancla local o
       remota) o fusión que lanza / devuelve algo inesperado → como antes: la remota a la nota y la
       local a una **copia de conflicto con solo esas secciones** (`plan.copySections`,
       `buildConflictCopy`/`writeConflictCopy` con `onlySections`; dedupe por `conflictCopied` de esos
       ops, `journalMarkConflictCopied`). Las secciones con `delete` pendiente no se tocan.
    3. **Ancla** (si viene en el lote, `mergeAnchors`, comparando sin `updated:` contra la base): solo
       cambió un lado → ese lado (si gana el local y el `updated` remoto no es anterior, el resultado
       lleva `updated` = ahora: el `updated` del servidor nunca retrocede, lo leen los clientes LWW);
       mismo contenido → el remoto; ambos → **base = ancla remota** (título, grupo, carpeta, nombres y
       resto de metadatos de secciones del remoto) + las secciones locales que el remoto no
       lista y cuyo fichero existe aquí (creadas en este dispositivo), quitando las que solo lista el
       remoto, faltan aquí y tenían base (borradas aquí desde la base); `aiHidden` de cada sección y
       `favorited` en **OR** (oculta a la IA en cualquiera de los dos lados sigue oculta), `tags` **unidas**
       (salen del contenido de las secciones, que sobrevive de los dos lados); `updated` = ahora. **En
       todas las ramas** se vuelven a listar las secciones cuyo cambio local se conserva en disco
       (keep / keep-local / pendientes) y las que se reescriben desde el remoto sobre un fichero que
       faltaba aquí (`withKeptLocalSections`) — si no, la edición quedaría en un fichero huérfano que no
       lista nadie (sección borrada en el otro dispositivo y editada aquí, o al revés). Si la
       carpeta **conserva cambios locales** (secciones keep/keep-local o pendientes fuera del lote) y el
       `updated` local es posterior, el resultado lleva el `updated` local (el ancla del servidor debe
       decir cuándo cambió la nota por última vez). Ancla **cifrada** o ilegible en conflicto → no se
       fusiona: la remota gana la carpeta entera y la **carpeta local entera** va a la copia (como antes;
       todas las filas remotas se aplican y se completan todos los upserts pendientes de la carpeta).
       Base del ancla = seq remota.
    4. Ejecución: copia primero (lee el disco; si falla lanza → retry set, nada escrito); los upserts
       que se van a completar se marcan `stale` + se cancelan sus timers (persistido — si el aplicado
       falla a medias el drain no los sube); borrados, escrituras (**secciones primero, `note.md` el
       último**), bases, settles y **re-subida** (`schedulePushUnguarded`, que quita `stale`) de todo lo
       que acaba distinto del servidor — el ancla fusionada se sube con base = seq remota.
    El escenario del bug queda: secciones del PC aplicadas (el portátil no las tocó), la del portátil
    conservada, ancla con el `updated` del portátil re-subida con base = seq del PC, sin copia; el
    catch-up solo sube la sección del portátil. Si ambos tocaron la misma sección → fusión de líneas en
    la nota (marcas ⚠️ solo si tocaron las mismas líneas), sin copia.
  - **Fusión de líneas de una sección (2026-11-06).** El bug: el CLI (`noteflow add "- [ ] …" --section
    "Improvements"`) añadió una línea al final de una sección cuya versión remota la app de escritorio
    ya había bajado al mismo dir de notas; la base del CLI seguía en la versión anterior → push `stale`
    → el pull veía "cambiaron los dos" y creaba "<título> (copia en conflicto …)" idéntica a la remota
    salvo la línea. Ahora `mergeSectionText(base | null, local, remote, labels) → {content, conflicts}`
    (puro, `cloudSyncLogic.ts`; espejo en `cli/noteflow.js`, paridad en
    `tests/cli/cloudThreeWay.test.ts`; casos en `tests/electron/sectionMerge.test.ts`):
    - **Por líneas**, comparadas sin terminador (LF/CRLF); LCS con Myers (prefijo/sufijo común
      recortados; más de 1500 líneas distintas → el medio es un único hunk, tiempo y memoria acotados).
    - **Con base:** diff3 — las líneas de la base que conservan los dos son estables; entre ellas, un
      trozo que cambió un solo lado toma ese lado, el mismo cambio en los dos se toma una vez y uno que
      cambiaron los dos distinto se **refina con la unión de dos vías** (las líneas comunes a las dos
      versiones no son conflicto: así el caso real — base vieja `[a,b]`, remota `[a,b,X]`, local
      `[a,b,X,Y]` — da `[a,b,X,Y]` limpio).
    - **Sin base** (o sin su contenido): unión de dos vías del diff local↔remota — un hunk con líneas de
      un solo lado se conserva (adición; un borrado de un lado **resucita**, asumido), uno con líneas de
      los dos lados es conflicto. Consecuencia: sin contenido de base, una línea editada en un solo lado
      no se distingue de un conflicto (sale con marcas).
    - **Bloque de conflicto** (decisión del usuario: las dos versiones en la misma nota, nunca nota
      aparte), separado por líneas en blanco para que cada marca sea su propio bloque markdown (el
      editor parte bloques por `\n\n`; sin el hueco el blockquote se tragaría las líneas):
      `> ⚠️ Sync conflict (2026-11-06 09:38) — version from DESKTOP-ABC:` · líneas del equipo que
      fusiona · `> ⚠️ Sync conflict — version already synced:` · líneas remotas · `> ⚠️ End of sync
      conflict` (ES: `Conflicto de sincronización (…) — versión de DESKTOP-ABC:` / `… — versión ya
      sincronizada:` / `Fin del conflicto de sincronización`). **Nunca "este dispositivo"**: el texto
      fusionado se sincroniza y lo leen los demás, así que la marca nombra al equipo que fusionó
      (`os.hostname()`; en el CLI `os.hostname() + " (CLI)"`) y la fecha/hora local de la fusión, y la
      otra versión es "la ya sincronizada" (la remota) — revisión del 2026-11-06. Plantillas con
      `{time}`/`{device}`: desktop `electron/i18n.ts` `sync.conflictMarkers`, resueltas con
      `sectionConflictLabels` (puro, `cloudSyncLogic.ts`) en el inyector de `main.ts`
      (`cloudSync`/`githubSync.setConflictMarkerLabels`, se evalúa en cada fusión); CLI:
      `SECTION_CONFLICT_LABEL_TEMPLATES` según `settings.language` (`conflictMarkerLabels`; paridad de
      plantillas y de `sectionConflictLabels` en `tests/cli/cloudThreeWay.test.ts`). Sin etiquetas
      inyectadas (tests) → `DEFAULT_SECTION_CONFLICT_LABELS`, neutras ("version from the merging
      device").
    - **Finales de línea:** el resultado usa el de la remota (si no tiene, el local; si no, LF); el
      salto final: con base, en tres vías sobre el flag; sin base, el del lado que aporta la última
      línea (común/conflicto → OR). Añadir una línea al final sin `\n` da remota + línea, sin duplicar
      ni pegar.
    - **Contenido de la base** (para el diff3 de verdad): almacén **direccionado por contenido**, un
      fichero por hash (`hashForBase` de una sección = sha-256 del contenido). Desktop:
      `userData/cloud-base-content/<hash>` (`electron/cloudBaseStore.ts`); CLI:
      `<dir de ajustes>/cli-cloud-base-content/<hash>`. Solo ficheros de **sección** (el `note.md` se
      fusiona con `mergeAnchors`). Se escribe en cada registro de base de sección con contenido conocido
      (`recordPulledBase` en todas las ramas del pull, `plan.baseContents` del planificador — incluido
      el eco en vuelo —, bases "vistas" del bootstrap, subida aceptada por la v2), tmp + rename,
      best-effort. Al final de un pull correcto se **podan** los blobs que no referencia ninguna base de
      sección (desktop tras el `patchSettings` del watermark; CLI al final de `cloudPullNow`, contra
      `cliCloudBasesSnapshot` **releído del fichero**, dejando los de menos de 10 min y sin podar nada
      si no hay ninguna base de sección — `sync.md` § "La línea de una tarea de agente en la fusión"). Un cambio de cuenta borra el directorio (`resetCloudSyncState` /
      `clearCliCloudBases`). El planificador recibe `baseContent(relPath, hash)` y **verifica** el hash
      de lo que devuelve; un blob que falta (bases de antes de este cambio, poda concurrente de otro
      proceso del CLI), corrupto, una base `''` (tombstone) o `UNKNOWN_BASE_HASH` (bootstrap) → unión de
      dos vías. La E/S queda fuera de la lógica pura.
    - **Aviso:** desktop `CloudSyncStatus.conflictMerges` / `ActiveSyncStatus.conflictMerges`
      (`{count, titles, at}`, mismo tipo y vida que `conflictCopies`: sesión, acumulado; se limpia con
      `sync:dismiss-conflict-copies`, al cambiar de cuenta y al desactivar Cloud; GitHub tiene el suyo,
      ver `sync.md`) → mismo bloque ámbar y
      punto del botón de sync ("N note(s) were changed on the same lines here and on another device. Both
      versions were kept…"). Una fusión limpia no avisa. CLI: `Merged with conflicts: "<título>" — both
      versions kept, look for the ⚠️ markers`.
    - **Poda en el CLI:** solo si el último guardado de las bases (`flushCliCloudBasesBestEffort`) fue
      bien — si no, el fichero de bases en disco podría referenciar blobs que la poda borraría.
    - **Residuales:** fuera de alcance y como antes: ancla en conflicto cifrada/ilegible (`whole` →
      copia de la carpeta entera), tombstone `'lost'`, ramas sin base de ancla (wholesale / por
      secciones), notas cifradas. Los finales de línea mixtos de un fichero se normalizan al de la
      remota. Una sección con marcas que el usuario no resuelve se sincroniza tal cual (las marcas son
      texto). El **GitHub Sync** de la app usa la misma fusión desde su camino de conflicto (base
      pedida por sha a la API de git blobs, `electron/githubMerge.ts`; ver `sync.md` "Subida
      condicionada (QA B3)"), y el CLI con GitHub también, en el camino de conflicto de su push
      (`githubResolveConflictDir`).
    - **Inserciones en el mismo sitio:** con base, si los dos lados solo **añadieron** líneas donde la
      base no tenía nada (p. ej. cada dispositivo añadió una tarea al final de la misma checklist), se
      conservan las dos (primero la remota) **sin marcas**: no se pisa nada. Sin base no se puede
      distinguir de una edición → marcas.
  - **Bootstrap de bases (una sola vez, al actualizar):** sin él, un portátil recién actualizado que
    edita offline una nota antes de que tenga base repetiría el bug tal cual. `needsBasesBootstrap`
    (puro): dispositivo con estado previo (`pullSeq`, `pullCursor` heredado o `lastSync`) y sin
    `settings.cloudSync.basesBootstrapped` → ese pull es una **reconciliación completa desde seq 0 con
    tombstones** (`planPullQuery(s, {bootstrapBases: true})`, el mismo modo que el `pullCursor`
    heredado) y **toda** carpeta local va por la rama de tres vías con bases sintetizadas
    (`synthesizeBootstrapBases`, puro) para los ficheros sin base real:
    - fila **ya vista** (`seq` ≤ el watermark previo y fuera del retry set): es lo que este dispositivo
      reconcilió → **base real** `{seq, hash(fila)}`, persistida. Local idéntico → nada; local distinto
      → cambio local, se conserva y se sube sobre esa seq. Un tombstone ya visto no recibe base (regla
      histórica);
    - fila **no vista** (cambio remoto desde el último pull de este dispositivo; la versión que
      sustituyó ya no existe en el servidor) → base **supuesta**, solo para el plan, con `seq` justo por
      debajo de la de la fila: si el fichero tiene **upsert pendiente** (edición offline antes del primer
      pull de esta versión), o la carpeta tiene **ediciones no apuntadas** (`note.md` sin op pero con
      `updated` > `lastSync`: Cloud desactivado, CLI) → contenido desconocido (`UNKNOWN_BASE_HASH`) →
      idéntico = adopt, distinto = **conflicto** (unión de dos vías de la sección en la nota — sin
      contenido de base —, marcas si los dos lados tienen líneas propias; el `note.md` se fusiona) —
      **nunca se pisa en silencio**; si no, el fichero local se toma como no
      cambiado desde el último sync (su propio hash; `''` si falta) → se aplica el cambio remoto.
    `basesBootstrapped = true` se escribe en el **mismo** `patchSettings` que avanza `pullSeq` (en todo
    pull correcto: también un primer sync o un dispositivo que ya tiene bases, que no lo necesitan); un
    cambio de cuenta lo borra con el resto. **No** se condiciona a "`bases` vacío" (lo que se pidió): un
    bootstrap abortado (`PullAbortError`, caída) ya habría dejado bases parciales persistidas y no se
    reintentaría nunca; las bases reales existentes tienen prioridad sobre las sintetizadas.
    **Desviación deliberada de "difiere + pendiente → copia":** se aplica solo a las filas **no
    vistas**. Para una fila ya vista (el remoto no cambió desde el último pull) la edición offline se
    conserva y se sube sin copia: copiar ahí sacaría la edición a una copia y revertiría la nota en el
    caso más común (editar offline sin que nadie más toque la nota). Coste: baja el corpus entero una vez
    y lee cada carpeta local; los metadatos de raíz siguen la regla de siempre (como en la reconciliación
    del cursor heredado). **Carpetas que fallan en la siembra** (error de disco → retry set): no pierden
    la protección. Sus bases supuestas nunca se guardaron, así que el reintento (sin contexto) volvería a
    la regla LWW — el bug original. Se persisten en `settings.cloudSync.basesBootstrapPending`
    (`{seenSeq, lastSyncMs, retryKeys, dirs}`: el contexto de la siembra + las carpetas fallidas,
    `nextBootstrapPending`/`parseBootstrapPending`, puros) en el mismo patch que avanza `pullSeq`; cada
    pull aplica ese contexto a esas carpetas cuando vuelven en el lote y las quita al reconciliarlas sin
    error. Elegido frente a "no poner el flag mientras falle alguna": un error de disco permanente
    haría una reconciliación completa en cada pull para siempre. Un cambio de cuenta lo borra. Tests:
    `synthesizeBootstrapBases`, `needsBasesBootstrap`, `nextBootstrapPending` y escenarios
    "laptop just updated" en `tests/electron/cloudThreeWay.test.ts`.
  - **Pull pronto tras un stale:** cuando una subida condicionada vuelve `stale` (v2 o 0011),
    `cloudSync.onRemoteConflict` avisa a `main.ts` (`scheduleCloudStalePull`), que lanza un ciclo de
    Cloud (`runCloudSyncCycle`) a los `staleResolvePullDelay` ms: debounce de 3 s (un solo timer armado a
    la vez) y **mínimo 30 s entre dos** de estos pulls (un fichero que vuelve a quedar stale no puede
    encadenar pulls); solo con Cloud activo y el pull inicial OK, y se re-arma si hay subidas propias en
    vuelo (el ciclo se apartaría). Mismo papel que `githubSync.onRemoteConflict`.
  - **Residuales (asumidos):**
    - **Transición residual:** tras el bootstrap toda carpeta sincronizada tiene base. Las ediciones
      no apuntadas en el journal sobre ficheros cuya fila ya se había visto se suben sin más (no hay
      forma de saber si el remoto también cambió antes: no cambió, porque la fila es la vista); el caso
      límite histórico "sección local desfasada que se saltó por LWW" se sube igual que antes.
    - El **CLI** (`cli/noteflow.js`) tiene la misma fusión en tres vías desde el 2026-11-04 (bases
      propias, v2, bootstrap; ver "Cliente CLI (headless)" → "Fusión en tres vías"). Interop: cada
      cliente tiene sus bases; una subida de uno cambia la `seq` → el otro la ve como cambio remoto en
      tres vías, y una subida con base puede quedar `stale` si el otro escribió entre medias (lo
      resuelve el pull).
    - Fusión del ancla a nivel de **campo** limitada (no hay contenido base, solo su hash): con ambos
      lados cambiados — fácil, porque las `tags` salen del contenido y casi cualquier edición de
      secciones con etiquetas cambia el frontmatter — gana el frontmatter remoto en título, grupo,
      carpeta, `archived`, `expiresAt`, nombres/`isRawMode` de las secciones: un cambio local de esos
      campos se pierde (el contenido de las secciones no). Se salvan `aiHidden` (OR por sección),
      `favorited` (OR) y las `tags` (unión); consecuencia del OR: quitar `aiHidden`/favorito en un lado
      mientras el otro edita la nota no se respeta (se vuelve a ocultar/marcar — preferible a exponer a
      la IA y al proxy una sección oculta).
    - Una sección que solo lista el ancla remota, que falta aquí, **no** tenía base y no viene en el lote
      (p. ej. borrada aquí y su tombstone ya reconciliado) se mantiene en el ancla fusionada → el editor
      la mostraría vacía.
    - Los **borrados locales** (`scheduleDelete`/`deleteDir`) siguen sin condición de base: borrar una
      sección/nota que otro dispositivo acaba de editar la tombstonea igual. (Al revés — borrada aquí,
      editada allí — la edición remota vuelve y queda listada, ver paso 3.)
    - Las versiones propias (abajo) se recuerdan **solo en memoria** de este proceso: si la app se
      cierra con la subida comprometida en el servidor pero sin respuesta, y el usuario ya había
      guardado otra versión, el siguiente pull ve un conflicto y lo **fusiona** (marcas espurias si las
      dos versiones tocan las mismas líneas; no se pierde nada). Tampoco cubre a **otro proceso** sobre
      el mismo dir de notas: el CLI tiene su propio almacén de bases, así que para él una versión que
      subió la app es remota (y al revés). Desde el CLI 2.26.0 eso ya no da una fusión falsa en el CLI
      cuando lo local es exactamente lo último que reconcilió la app ("Base adoptada de la app
      (Cloud)"); la app no hace lo recíproco con lo que reconcilió el CLI.
    - Una versión propia se reconoce por **hash + `updated_at` enviado**. Si entre el intento que se
      confirmó sin respuesta y el pull la fila cambia de `updated_at` (no debería: solo la reescribe
      otra subida), o el `updated` del ancla no se pudo leer al enviar, no hay eco y se fusiona como
      con cualquier otro dispositivo (posible bloque espurio; nunca pérdida).
    - Cuando el pull adopta una fila propia con **otra** versión del fichero en la red, esa se
      rechaza y el texto local se re-sube con un timer; si además había una subida en cola, sube ella
      y el timer repite el mismo contenido 5 s después (una escritura redundante, aceptada).
    - Timer + drenaje del journal sobre el mismo fichero: antes la segunda salía `stale` sin efecto;
      ahora espera y sube el mismo contenido otra vez sobre la seq de la primera (redundante; no se
      deduplica porque el hash del ancla ignora `updated:` y se perdería ese cambio).
  - 📌 **Versiones propias en el pull y subidas en serie por fichero (2026-11-21).** Caso real: un
    bloque `⚠️ Sync conflict` entre **dos guardados seguidos de la misma línea** hechos en el mismo
    equipo ("…la IAtambién…" / "…la IA también…"), escrito por un pull que disparó la subida de otro
    proceso (un `noteflow task report`). Una versión que subió **este** dispositivo se trataba como
    ajena cuando su fila ya estaba en el servidor y su base aún no en `SyncState.bases`. Dos vías,
    las dos reproducidas con el motor real (`tests/electron/cloudOwnUploadEcho.test.ts`):
    1. **Respuesta perdida.** `restWithRetry` reintenta tras un error de red, un timeout (15 s) o un
       5xx. Si el primer intento **sí** se confirmó en el servidor, el reintento lleva la misma
       `p_base_seq`, que su propia fila ya movió → la RPC responde "stale" de una versión que el
       servidor tiene. La base se queda en la anterior y, si el usuario guarda otra cosa antes del
       pull, este veía `seq > base`, local distinto → fusión contra su propio guardado anterior.
    2. **Dos subidas del mismo fichero a la vez** (la primera tarda más que el debounce — p. ej. por
       ese reintento —, o timer + drenaje del journal / `pushPathsNow`). Solo se recordaba **un** hash
       en vuelo por fichero: la segunda lo pisaba (y al terminar lo borraba), así que el eco de la
       primera dejaba de reconocerse; además la segunda salía "stale" contra la fila de la primera.
    Arreglo (solo app, `electron/cloudSync.ts` + helpers puros en `cloudSyncLogic.ts`; el planificador
    `planThreeWayDir` y su espejo del CLI **no cambian**):
    - **Subidas en serie por fichero** (`uploadFileRow`, cola `uploadQueues` por relPath; otros
      ficheros no esperan). Cada subida manda la base **sobre la que se escribió su contenido**: la
      que había al encolarse (ya no la que haya tras los `await` de cifrado) o, si esperó turno, la
      que decide `queuedUploadBaseSeq`: base sin cambios → esa seq; base movida a **una versión de
      este dispositivo** (`ownBaseSeqs`: la seq de la base cuando la puso una subida propia que
      aterrizó o un pull que adoptó una fila propia) → la seq nueva; movida a otra cosa (un pull
      reconcilió la versión de otro dispositivo mientras esperaba) → **`stale` sin enviar nada**
      (mandarla sobre la seq nueva pisaría lo que el pull acaba de fusionar; el pull ya dejó
      programada la subida del resultado). Las forzadas no miran la base. El cambio de cuenta se
      comprueba tras la espera (`assertGeneration` con la generación capturada al encolar); journal,
      `stale`, `force` y la puerta de origen, como antes.
    - **Regla de "versión propia"** (`ownEchoHashes` → `inFlightHashes` del planificador). Una fila
      remota es una versión de este dispositivo solo si coinciden **el hash del contenido y el
      `updated_at`** con los de una versión suya que esté en una de estas listas (por fichero,
      solo en memoria):
      1. `sentUploads` — subidas **en la red** ahora mismo (petición enviada, sin respuesta). Las que
         esperan en cola no cuentan: aún no pueden tener fila.
      2. `unconfirmedUploads` — subidas que acabaron sin base confirmada **y** en las que algún
         intento terminó en error de red, timeout o 5xx (pudo confirmarse sin que llegara la
         respuesta). Hasta 8 por fichero; se olvidan cuando el fichero vuelve a tener base (subida o
         pull) y al resetear el estado. **No** se apunta lo que con certeza no llegó: un `stale`
         limpio del servidor, el `stale` local de una subida en cola, ni un fallo anterior a la
         petición (claves bloqueadas, sin sesión, puerta de origen, cambio de cuenta). No se ofrece
         si el fichero local sigue siendo esa versión (se asienta como siempre: *adopt*, sin
         re-subida).
      3. `scheduledSaves` — guardados de la app programados desde la base (hasta 64): otro proceso del
         equipo (el CLI) puede subir uno antes que ella, con el `updated` del ancla que haya en disco **en
         ese momento**; se reconoce si es el del guardado o el que leyó la subida de la app. Nunca lo que
         programa el catch-up en vivo. Un rechazo limpio relee la fila y solo quita la versión si la fila
         no es un guardado propio; al confirmarse una, se olvidan ella y las anteriores. Como la 2, no si
         lo local sigue siendo esa. Límites en `sync.md` § «Versiones propias en GitHub».
      El `updated_at` es lo que distingue la fila propia de **los mismos bytes escritos por otro
      dispositivo** (lleva su propia hora de edición): esa nunca es eco y sigue las reglas normales
      de tres vías. Caso que lo exige (test A→B→A): aquí se guarda B y luego otra vez A, las dos
      subidas fallan sin red, y el móvil sube un B idéntico; tratarlo como eco dejaba A en los dos
      lados y el cambio del móvil desaparecía. Ante la duda, no es eco: como mucho un bloque espurio.
    - **La edición local siempre acaba subiendo.** Cuando el planificador adopta una fila propia como
      base deja el texto local sin tocar y, si su op está pendiente y no `stale`, no programa subida.
      Si en ese momento hay **otra** versión del fichero en la red, lleva la seq anterior y saldrá
      `stale` sin que nadie la reenvíe (el drenaje se salta las `stale` y no viene ninguna fila
      nueva): `reconcileDirThreeWay` programa entonces la re-subida del texto local
      (`schedulePushUnguarded`; el timer es dueño de la op, así que el rechazo tardío no la marca).
      Una subida que estaba **en cola** sale directamente sobre la seq adoptada (`ownBaseSeqs`).
    - Nota sobre el síntoma: con la base **sin** la línea (add/add puro) y su contenido guardado, la
      fusión no deja bloque sino **las dos líneas** (regla `insertsOnly`); el bloque sale cuando la
      base ya tenía el principio de la línea (autoguardado mientras se escribe) o no hay contenido de
      base (unión de dos vías). Las dos cosas quedan cubiertas.
    - Tests: `tests/electron/cloudOwnUploadEcho.test.ts` — helpers puros y el motor real contra un
      servidor simulado; los casos de "acaba subiendo" se cierran con el ciclo normal (pull + drenaje
      + timers con reloj falso), sin push manual.
- 📌 **GitHub también sube condicionado (QA B3, resuelto):** el sha de la Contents API solo es un
  token de concurrencia, así que el GitHub Sync usa como "versión que este dispositivo vio" su caché de
  shas reconciliados (base) y compara en tres vías por fichero (base / GitHub / local): una subida o un
  borrado sobre un fichero que cambió en GitHub desde su base se retiene (op `stale`, pull inmediato),
  y el pull aplica la versión remota de la carpeta guardando la local como copia de conflicto si
  difiere. Base desconocida ⇒ comportamiento histórico. Solo con GitHub como backend activo (con Cloud
  activo GitHub es su espejo y sube incondicional). Detalle y residuales en `sync.md` "Subida
  condicionada (QA B3)".
- **Regla de secciones sueltas (pull por carpeta, necesaria con el cursor por seq):** un ancla y sus
  secciones son subidas independientes y pueden caer en pulls distintos (en cualquier orden).
  (Rige para las carpetas **sin base de ancla**; con base, la rama de tres vías decide cada fila por su
  `seq` frente a la base y el caso queda cubierto sin mirar `updated` — ver "Fusión en tres vías".)
  - El grupo trae el ancla y `shouldApplyRemoteDir` (remota más nueva, o carpeta local inexistente)
    → se escribe el ancla + todas las filas del grupo (como siempre) **+ las secciones que el ancla
    lista, no vienen en el grupo y NO existen en el disco local** (o tienen un upsert pendiente,
    ver "Subidas condicionadas"): `listAnchorSectionFiles` (puro, `cloudSyncLogic.ts`; espejo en
    el CLI) saca `sections[].file` del frontmatter (fallback `<id>.md`, `[]` si la nota está
    cifrada, solo nombres `.md` planos), y `fetchRemoteRows` las pide en **una** petición
    `path_key=in.(…)` con `CLOUD_PULL_COLUMNS`, las descifra y valida (ruta descifrada = la pedida
    + `isSafeCloudRelPath`; respeta `shouldPullSkipFile`). Se piden **antes** de escribir nada: un
    ancla en disco sin sus ficheros de sección hace que el editor los recree vacíos en la siguiente
    edición y los suba por encima de los buenos. Se escriben las que no son tombstone; una sección
    listada que el servidor aún no tiene (subida pendiente en el origen) se deja como esté y llega
    después por la regla de secciones sueltas (su seq será mayor). Cubre el caso "secciones de una
    nota NUEVA en un pull anterior a su ancla" (ese pull las salta porque `fetchRemoteAnchor` aún no
    encuentra ancla). **Fallo de esa petición (HTTP/red) → aborta el pull entero** (`PullAbortError`
    en la app, error marcado `abortPull` en el CLI; el catch por carpeta lo re-lanza) **sin
    persistir `pullSeq` ni `lastSync`**: el pull es idempotente y el siguiente reintenta desde el
    mismo watermark (avanzarlo perdería esa versión remota en este dispositivo). Las filas que sí
    llegan pero no descifran van al retry set (5 intentos); las que no casan con la ruta pedida son
    errores por carpeta permanentes. Ninguna de las dos aborta. **Coste:** una petición extra solo cuando un ancla aplicada lista secciones que
    faltan en disco — no en cada edición: el renderer solo sube las secciones que cambian
    (`src/lib/noteUtils.ts`), y las que ya están en local o están al día o les llega su propia fila
    con seq mayor (regla de secciones sueltas). **Caso límite aceptado:** una sección local
    desfasada en un conflicto en el que el local era estrictamente más nuevo cuando llegó la fila
    remota de esa sección (no se aplicó) y luego llega un ancla remota aún más nueva que no la
    re-sube: se queda la local — rige "la más reciente gana" (LWW) por carpeta, como antes.
  - El ancla del grupo es un **tombstone** → regla de borrado de siempre (`updated <= lastSync`),
    salvo upsert pendiente bajo la carpeta (guard del journal + resurrección, ver "Deletes").
  - El ancla no se aplica (ausente del grupo, o no más nueva) y la carpeta local **existe** → cada
    fila de sección del grupo se aplica **individualmente** si `shouldApplyRemoteSection(sección,
    local)` = `updatedAtMs >= localUpdatedMs` (la sección heredó el `updated` de su versión: `>=`
    cubre "misma versión, la sección llegó después"; con ediciones locales propias el `updated` local
    es estrictamente mayor y se respeta). Un tombstone de sección con esa condición → unlink, salvo
    que haya un upsert pendiente de ese fichero (`hasPendingUpsert`). Respeta los guards del journal
    (`shouldPullSkipDir`/`shouldPullSkipFile`). Antes este caso descartaba el
    grupo entero y el contenido de sección se perdía en silencio.
  - Carpeta local inexistente y grupo sin ancla → `fetchRemoteAnchor`; si existe y no está borrada,
    se aplica como ancla nueva (rama de arriba, con la recogida de secciones listadas); si no, se
    salta — las secciones se recuperarán cuando llegue el ancla.
- **Journal (decisión):** reutiliza las transiciones puras de `electron/syncState.ts` pero
  persiste en su PROPIO `userData/cloud-sync-state.json` (los dos backends no deben reproducirse
  ops mutuamente); el sha-cache no aplica (el pull incremental ya evita trabajo), pero el mismo fichero
  guarda las **bases** de la fusión en tres vías (`bases`, ver "Fusión en tres vías"). Pushes con
  claves bloqueadas o offline quedan journaled y drenan tras unlock/reconexión (en el ciclo que dispara
  la unión al canal Realtime — al desbloquear arranca la suscripción, y tras un corte de red el re-join
  —, en un sync manual o, como tarde, en el tick de 5 min)
  (`retrySyncJournal`, mismo contrato que GitHub, salvo que se salta los ops `stale` y sube
  forzados los `force`). Un 403 de RLS (suscripción caducada) se mapea
  a `syncError` accionable, **pausa** el drain de escrituras mientras la entitlement local
  también diga "no cloud" (sin bucle de reintentos) y lanza un `account.refreshEntitlements()`
  fire-and-forget (`markEntitlementBlocked`, salvo que la vista local ya sepa —fresca— que no hay
  `cloud`), cuya respuesta fresca "sin `cloud`" **desactiva Cloud** (§ 3, "Auto-activación…" punto 3).
  Mientras siga activo, el drain pausado **repone `syncError` = error de suscripción** (el pull previo
  del ciclo lo había limpiado), para que la UI y "Sync now" no den por bueno un sync que no puede subir
  nada; el pull sigue permitido. Los logs de consola del motor **no llevan
  relPaths ni dirs** (contienen el título de la nota; los errores de `fs` se loguean solo por su
  `code`, `redactError`); los `syncError` de la UI sí pueden llevarlos (no se loguean).
- Gate de push hasta el primer pull OK (`initialPullStatus`, como GitHub) +
  `flushPendingLocalChanges`: en la PRIMERA sincronización (sin `lastSync` previo) esto sube el
  corpus local entero, metadatos incluidos (las notas, condicionadas: lo que el servidor tenga más
  nuevo no se pisa). En los arranques siguientes encola los ficheros cuya **base** conocida difiere
  del disco y, sin base, los de las carpetas con `updated` > `lastSync` previo (`filesNeedingCatchUp`).
  Con la puerta cerrada **no se sube nada** (tampoco el drain), pero
  `schedulePush`/`pushPathsNow` **sí apuntan el upsert en el journal** (sin timer —
  `planLocalPush` → `'journal'`): así el primer pull ve esas ediciones como pendientes (guards de
  borrado, copias de conflicto) en vez de sobrescribirlas. Metadatos: una edición de
  `groups.json`/`note-order.json`… apuntada con la puerta cerrada solo cuenta como edición local
  pendiente (`planMetadataPull`: unión prefiriendo lo local, o se conserva lo local) si hay un
  `lastSync` previo. En el **primer pull** de un dispositivo o cuenta (sin `lastSync`) se ignora el
  pendiente (`metadataPendingForPull(pending, firstPull)` en el llamador, `planMetadataPull` no
  cambia; espejo en el CLI): rige la regla documentada del primer pull — **copia de seguridad** de
  lo local y luego gana lo remoto / unión prefiriendo lo remoto —, el op se completa
  (`settlePathUpload`, sin re-armar la unión como edición pendiente) y el catch-up sube lo que quedó
  en disco. Sin esto, un `ui-settings.json`/`note-order.json` de la cuenta A apuntado con la puerta
  cerrada (dispositivo nuevo con e2ee bloqueado, reinicio tras un primer sync fallido, la siembra de
  `ui-settings` al arrancar en `themeStore`/`editorSettingsStore`, cambio de cuenta) se habría
  conservado y subido encima de la copia de la cuenta B.
- **Metadatos en el primer pull (sin `lastSync` previo — también tras un cambio de cuenta):** antes
  `templates.json`, `folders.json`, `groups.json`, `note-order.json`, `ui-settings.json` y
  `section-colors.json` se sobrescribían sin merge ni copia y el catch-up subía lo sobrescrito (se
  perdían los grupos/carpetas/plantillas propios del dispositivo). Ahora (`planMetadataPull`): antes
  de sobrescribir **cualquier** json cuyo contenido local difiera se copia a
  `userData/cloud-metadata-backups/<ISO con ':'→'-'>/<fichero>` (nunca dentro del dir de notas, que
  se sincroniza); los mergeables (`CLOUD_MERGEABLE_METADATA`: groups, folders, templates y
  snippets) reciben la **unión por `id` prefiriendo lo remoto**
  (`mergeMetadataById`: colisiones → lado preferido, su orden primero y luego los extras del otro;
  si alguno no es un array de objetos con `id` string, no se mezcla) y el catch-up la sube; los
  demás: gana lo remoto (con copia). En pulls posteriores gana lo remoto como siempre, salvo la regla
  de edición pendiente de "Subidas condicionadas". Al no haber tombstones de estas entradas, una
  borrada en un solo lado vuelve desde el otro (asumido). Se loguean solo recuentos.
- **Dueño de la cuenta (`settings.cloudSync.userId`):** `disableCloudSync()` conserva
  `lastSync`/`pullSeq`/`pullRetry`/journal (re-habilitar retoma incremental y los deletes pendientes
  no se pierden) — **para la misma cuenta**. `bindCloudSyncToAccount(userId)` (lo llama `main.ts`
  en cada `handleAccountStatusChanged`) y `ensureStateOwner()` (en cada punto de entrada que toca el
  servidor o el journal: enable, `pullNotes`, `retrySyncJournal`, timers de `schedulePush` al
  dispararse, `pushPathsNow`, `scheduleDelete`, `scheduleDeleteDir`) comparan con
  `account.getUserId()`: si el dueño guardado es **otra** cuenta (`shouldResetCloudState`, puro,
  misma semántica que `cliCloudForUser` del CLI) se tira todo lo suyo — `pullSeq`/`pullCursor`/
  `lastSync`/`pullRetry`, journal **vacío** en `cloud-sync-state.json` (los ops de A jamás se
  reproducen en B), cache de claves de nota, timers armados, `initialPullStatus = 'pending'`,
  `entitlementBlocked`/`syncError` — y se guarda el nuevo dueño; el siguiente pull es un primer
  sync (con la copia/merge de metadatos de arriba). **Dueño desconocido** (estado de builds
  anteriores) → se **adopta** sin reiniciar (mismo razonamiento que el CLI, ver "Dueño
  desconocido"); solo se escribe si hay estado que poseer (no se crea `cloudSync` en máquinas que
  nunca usaron Cloud). Sin sesión → no-op. **Cambio de cuenta con trabajo en vuelo:** cada reset
  incrementa una **generación** (`stateGeneration`); `pullNotes`, `retrySyncJournal`, cada timer de
  push, `pushPathsNow`, los borrados y cada subida (`uploadFileRow`, que captura la DEK al empezar) la
  capturan al entrar y la re-comprueban tras cada `await` y antes de enviar cada petición: un pull
  iniciado con la cuenta anterior no persiste **nada** (ni `lastSync`/`pullSeq`/`pullRetry`, ni
  journal, ni `initialPullStatus = 'ok'`, ni catch-up — `AccountSwitchedError`), el drain se corta
  antes del siguiente op y una subida no llega a enviarse. Además la cache de claves de nota se vacía siempre que
  cambia la DEK en uso (se compara una huella sha-256, nunca se guarda otra copia de la DEK): las
  claves de nota de una DEK nunca se envuelven con otra. Las claves no se tocan (lock es acción
  aparte).
- **Origen del dir de notas — la puerta de Cloud (`syncOrigin.cloud`).** El dueño protege el
  **estado** (journal, `pullSeq`): al entrar B se resetea lo de A. Pero no protegía las **notas en
  disco**: tras el reset, el primer sync de B subía en el catch-up todas las notas que vinieron de A. Ahora
  el dir recuerda la cuenta con la que se reconcilió (`syncOrigin.cloud = {userId, email, notesDir}`) y,
  con otra cuenta (o un origen `stale`: el "usar solo las del repo" de GitHub sustituyó las notas) **y
  notas sincronizables en disco**, Cloud no mueve nada —ni pull, ni catch-up, ni drain, ni subidas, ni
  tombstones, ni espejo, ni ciclo/tiempo real— hasta que el usuario elige en el diálogo de origen (fusionar
  / usar solo las de la cuenta, archivando las locales / apagar Cloud). Detalle completo en `sync.md`
  "Origen del dir de notas" → "Puerta de NoteFlow Cloud". Puntos que tocan esta sección:
  - **Siembra:** sin `syncOrigin.cloud` pero con `cloudSync.userId` (instalación previa), ese userId es
    el origen; `bindCloudSyncToAccount` lo registra **antes** del reset que sobrescribe `cloudSync.userId`
    (siempre para el dir de notas por defecto, aunque el proceso use `NOTEFLOW_NOTES_DIR`).
    Si no puede escribirlo, no resetea y todo queda bloqueado (estado de otra cuenta = puerta cerrada).
    Sin origen ni dueño → se adopta sin preguntar (= "Dueño desconocido").
  - **Auto-activación** (login con suscripción, o compra con sesión): `applyAccountTransition` →
    `enableCloudSync` evalúa la puerta; si pregunta, `runCloudSyncCycle` sale pronto y nada sube ni baja
    antes de elegir (el diálogo se abre solo, y la titlebar muestra "Action needed").
  - **"Cancel" del diálogo = Cloud off** (`disableCloudSync` + `stopCloudAutoSync` +
    `dropRestoreSurface('cloud')`), con la sesión iniciada y notas y origen intactos. No se reactiva solo:
    una sesión restaurada al arrancar no es un login (`lastAccountSnapshot`), la baseline de entitlements
    no ve una transición `false→true` (y Cloud off no es una pérdida), y `dropRestoreSurface` borra la
    mitad Cloud de un registro `accountRestore` pendiente (si no, unas entitlements que llegaran tarde lo
    encenderían y volvería a preguntar). Vuelve a preguntar si el usuario enciende Cloud a mano, o en un
    **login nuevo** (que reactiva lo pagado por diseño — aceptado: es el momento de volver a decidir).
  - **"Usar solo las de la cuenta"** marca `syncOrigin.github` `stale` y desconecta GitHub Sync si
    estaba conectado (su repo tiene las notas apartadas).
- **Tiempo real (tramo 3, implementado):** `electron/cloudRealtime.ts` abre un **WebSocket puro**
  (el `WebSocket` global de Node 22 — sin `@supabase/supabase-js` ni `ws`) contra Supabase
  Realtime (protocolo Phoenix, vsn=1.0.0) y se une a un canal con `postgres_changes` sobre
  `public.files` filtrado `user_id=eq.<uid>` (migración `0006_cloud_realtime.sql` añade la tabla
  a la publicación `supabase_realtime`; sin `replica identity full` — `user_id` está en la PK).
  **El payload del evento NO se aplica en caliente** (es ciphertext): es solo una **señal** que
  `main.ts` debouncea (1,5 s — un push ajeno llega como ráfaga de filas) y convierte en un ciclo
  de sync normal (`runCloudSyncCycle`, runner single-flight que funde peticiones — ver "Orden del
  ciclo": auto-unlock managed → skip si hay mutaciones en vuelo → `pullNotes` → `retrySyncJournal` →
  broadcast). Detalles: heartbeat cada
  25 s (ack perdido = reconectar), token JWT fresco en cada reconexión + push `access_token`
  cada 45 min (expiran ~1 h), backoff exponencial con jitter (1 s → cap 60 s, reset al unirse),
  silencioso offline; **cada unión correcta al canal (la primera y cada re-join) dispara también el
  callback de cambio** (`isFreshJoin` en `cloudRealtimeLogic.ts`, testeado) → ciclo de catch-up
  inmediato para lo que cambió con el socket caído, sin esperar al tick de 5 min. Lógica pura (frames/clasificación/backoff) en `cloudRealtimeLogic.ts`,
  testeada en `tests/electron/cloudRealtime.test.ts`. **Ciclo de vida:** corre solo con Cloud
  enabled + sesión + claves unlocked — `syncCloudRealtimeState()` en `main.ts` reconcilia en
  cada transición (choke points: `emitCloudStatusChanged` y `handleAccountStatusChanged`; el
  sign-out lo para). El loop periódico queda como **red de seguridad** cada 5 min
  (`CLOUD_AUTO_SYNC_INTERVAL_MS`: cubre WS caído y drena el journal offline). El estado público
  expone `realtimeConnected` (informativo: icono de rayo del pie de la tarjeta de estado del botón
  de sync de la titlebar; unirse/caerse del canal **no emite evento** — la UI lo lee al refrescar).

### Cerrar sesión (sign-out) — implementado

**Principio: sin sesión, la app vuelve a su estado gratuito/local.** Lo de pago se presenta como
oferta, no como posesión rota — pero **no se destruye ni configuración ni datos**. La decisión
(qué apagar/activar dados el status previo, el nuevo y el registro) es una **función pura**,
`electron/accountTransition.ts` (`planAccountTransition`, testeada en
`tests/electron/accountTransition.test.ts`); `main.ts` la ejecuta en **cada**
`account:status-changed` (`handleAccountStatusChanged` → `applyAccountTransition`) y aplica el plan.

- **En la transición real `signedIn` true→false** (sign-out explícito **y** refresh token revocado,
  que ya hace `clearSession()` + `notifyStatusChanged()`):
  - **Cloud:** `disableCloudSync()` (`enabled = false`, conserva `lastSync`/`pullSeq`/journal, ligados
    a `cloudSync.userId`: si luego entra otra cuenta se reinician, ver "Dueño de la cuenta") →
    libera la exclusión mutua y GitHub Sync se reanuda solo si estaba conectado.
  - **Claves:** `resetCloudKeysSession()` (`cloudKeys.ts`) — **borra toda la sesión de claves**: la
    DEK de memoria + la cache `settings.cloudSync.encryptedDek` **y** el estado aprendido
    (`remoteKeysKnown` y `keysMode`, incluido el `keysMode` **persistido**). Cerrar sesión significa
    "esta máquina ya no puede descifrar mis notas". Los tres son **estado de la cuenta que se va**, no
    del dispositivo: heredarlos envenena a la siguiente cuenta que entre en esa máquina — con la DEK
    (`autoUnlockManaged` corta en `if (dek) return false`) leería notas ajenas; con `keysMode='e2ee'`
    heredado, una cuenta managed quedaría **atascada para siempre** en un formulario de passphrase
    (`doAutoUnlockManaged` corta en `keysMode === 'e2ee'` y `unlockCloudKeys` responde "this account
    uses standard encryption") **y reiniciar no lo cura** porque está en disco; con
    `remoteKeysKnown === false` heredado vería el formulario de setup y se comería un 409. Todo se
    re-aprende en el primer auto-unlock de la cuenta nueva.
  - **IA:** si el activo era `noteflow`, vuelve al proveedor BYO/local (ver § 3, "Al cerrar sesión").
  - **Memoria de restauración:** `settings.json` → `accountRestore` =
    `{identity: <email de la sesión que se cierra>, cloudEnabled, aiManaged}`. **Nunca** tokens ni
    secretos: un email y dos booleanos (`parseAccountRestore` lo valida al leerlo).
- **Al iniciar sesión — se activa lo pagado:** en la transición real `signedIn` false→true **dentro
  del proceso** (`verifyOtp`; una sesión restaurada del disco al arrancar NO cuenta, porque
  `lastAccountSnapshot` se siembra con ella), el registro efectivo pasa a ser
  `{identity: <email nuevo>, cloudEnabled: true, aiManaged: true}` — **sustituye** cualquier registro
  previo, sea de la misma cuenta (aunque al cerrar sesión tuviera todo apagado: un login es el momento
  de encender lo pagado) o de otra (que nunca se filtra a esta). Así se cubren el **primer login** y el
  **dispositivo nuevo**, no solo la vuelta de la misma identidad. Se activa cada mitad **condicionada
  a la entitlement viva** y solo si no está ya activa (`entitlements.cloud` → `enableCloudSync()`;
  `entitlements.ai` → `aiLlm.active = 'noteflow'`), y el registro se **consume**. Sin identidad
  (email vacío) no se hace nada y se borra cualquier registro viejo. ⚠️ Las entitlements llegan
  **asíncronas** (`initAccount` difiere el refresh 5 s; `verifyOtp` las trae al vuelo pero es
  best-effort), así que si en el login aún no se conocen el registro **se persiste** y se **evalúa en
  cada cambio de status** mientras la identidad coincida (también con la sesión ya estable, p. ej.
  tras un reinicio), consumiéndose solo cuando ya se conocen (`AccountStatus.entitlementsKnown`) —
  evaluar contra el placeholder `NO_ENTITLEMENTS` lo tiraría a la basura. Un registro de **otra**
  identidad encontrado con la sesión estable se borra sin aplicar nada. Sin entitlement, no se activa
  nada: la feature simplemente se ofrece. (El registro que escribe el sign-out sigue existiendo —
  documenta qué tenía la sesión que se fue — pero el siguiente login lo sustituye.)
  - **El pull inicial NO se lanza desde la activación:** en ese instante la DEK es normalmente `null`
    (el sign-out la soltó; un primer login nunca la tuvo), así que un `pullNotes()` inmediato solo
    dejaría `syncError = "Cloud keys are locked"`. Se habilita + `startCloudAutoSync()` y se dispara
    `runCloudSyncCycle()`, que hace el orden correcto: auto-unlock managed → pull → drenar journal (e2ee
    → formulario de passphrase; sin claves → setup en la tarjeta Cloud). Activar Cloud pausa GitHub
    Sync (exclusión mutua).
  - **Corte anti-sorpresa (`clearRestoreSurface`):** una acción **explícita** del usuario logueado
    sobre una de las dos superficies gana sobre el registro pendiente y borra **esa mitad** (IPC
    `cloud:enable` / `cloud:disable` → mitad Cloud; `ai:llm-set-config` con `active` → mitad IA). Sin
    este corte, un usuario que entra con el fetch de entitlements caído (el de `verifyOtp` es
    best-effort y, hasta que uno funcione, siguen desconocidas), decide dejar Cloud apagado, y ve cómo
    un `refreshEntitlements` posterior (o el diferido de 5 s del siguiente arranque) se lo enciende
    por detrás. Por mitades y no todo-o-nada: tocar el asistente no debe tirar la activación de Cloud
    que sigue esperando a que lleguen las entitlements.
  - **Comprar con la sesión ya iniciada** es el otro momento de auto-activación (baseline por
    identidad, `stepEntitlementBaseline`) — ver § 3 "Auto-activación al suscribirse / al iniciar
    sesión". No choca con este: en el login la baseline solo se fija (cambio de identidad), y cada
    camino omite lo que ya está activo.
- **Perder la suscripción con la sesión iniciada** apaga la superficie por el mismo camino que el
  sign-out (`disableCloud` / vuelta a BYO), pero **sin** `resetKeys` ni registro `accountRestore` (la
  cuenta no cambia): solo cuando un fetch **fresco** confirma la pérdida — ver § 3 "Auto-activación…"
  punto 3 (`planEntitlementSurfaces`).
- **Sesión bloqueada ≠ sign-out:** `status.sessionLocked` (llavero del sistema bloqueado, ver § 2)
  mantiene `signedIn` e identidad, así que ni `planAccountTransition` ni la baseline de auto-activación
  lo ven como un cierre de sesión — no se apaga Cloud ni se suelta la DEK ni se vuelve a BYO.
- **UI:** la vista general de Cloud (`CloudPanel.tsx` → `SyncOverview`) solo se pinta con sesión
  (sin sesión el panel es el detalle del plan aunque `enabled` siguiera a true) — con lo anterior ese
  caso ya no debería darse, pero la UI no puede mentir. No hizo falta copy nuevo: el
  "sin sesión" lo cubren el detalle del plan con su inicio de sesión inline (`PlanDetail`, en Cloud y
  en NoteFlow AI) y la línea de estado "Chat not set up" de `LlmConfigView`.

### Settings UI (tramo 4 — implementado)
- **Ubicación:** la página **Settings → Sync** (`SyncPanel.tsx`). La vista (`'overview' | 'cloud' |
  'github' | 'choose'`) se resuelve **una vez** cuando llegan ambos status; después solo cambia por un
  clic del usuario, salvo dos transiciones derivadas en el render (`effective`): un detalle cuyo backend
  queda en uso (Cloud activado desde su detalle, GitHub conectado desde su setup) **pasa a ser** la vista
  general, y una vista general sin nada en uso (apagado desde fuera, p. ej. al cerrar sesión) cae en la
  elección:
  - **Nada en uso** (Cloud no activado y GitHub no conectado) → **elección** (`SyncChooser`): línea de
    estado "Only on this device", y NoteFlow Cloud y GitHub Sync como **dos cards iguales** (para quién
    es, 3 viñetas, etiqueta de precio discreta — Cloud con `useOfferTag`, GitHub "Free" — y su botón
    "See NoteFlow Cloud" / "Connect with GitHub"); **ninguna preseleccionada** (antes caía en Cloud,
    o sea en el paywall). Debajo, sin sesión, "Already have NoteFlow Cloud? Sign in" (lleva al detalle
    de Cloud, que tiene el inicio de sesión). Al elegir, el panel del backend con un enlace "← Sync
    options".
  - **Un backend en uso** → su **vista general** (rediseño 2026-11; ya no hay selector de dos
    tarjetas: cambiar de backend casi nunca se hace). Shell común `SyncOverview.tsx`, que rellenan
    `CloudPanel` (Cloud `enabled`, tiene prioridad) o `GitHubOverview` (`GitHubSync.tsx`), de arriba
    abajo:
    1. **Tarjeta de estado** (`bg-surface-0`): icono del proveedor (Cloud tintado con accent), nombre
       + `StatusBadge` con el estado real (`getSyncDisplayState` de `src/lib/syncStatus.ts` — el mismo
       del botón de la titlebar —, salvo Cloud sin claves → "Setup needed"; lógica en
       `src/lib/syncOverview.ts`), una línea de datos (Cloud: última sync relativa · Realtime
       conectado/desconectado · cambios pendientes; GitHub: `owner/repo` ↗ · cada N min (intervalo
       real del autosync) · última sync) y **Sync now** (botón primario `PRIMARY_BUTTON`; Cloud →
       `cloudPull`, deshabilitado sin claves desbloqueadas; GitHub → `pullNotes`). El status vivo lo
       da el hook `src/components/useActiveSyncStatus.ts` (compartido con `TitleBar`), re-leído cada
       30 s (Realtime no emite evento).
    2. Debajo, el **mapa de sync** (`SyncMap.tsx`), **solo informativo** (divs, `role="img"` +
       `aria-label` que cuenta el mismo estado en palabras): Este equipo (SO real vía
       `window.noteflow.platform`) —[🔒 cifrado / cada N min]— proveedor (borde accent + halo) — Otros
       dispositivos (Cloud: "en tiempo real" o el intervalo si Realtime está caído) y, con un conector
       en L, el CLI. Debajo de Este equipo, discontinuo: GitHub "en pausa · espejo manual" (solo con
       Cloud activo y GitHub conectado) o NoteFlow Cloud "no activo" (con GitHub activo). Conectores
       accent si el proveedor sincroniza; discontinuos si está bloqueado / sin claves / con error / CLI
       sin conectar (`syncMapModel`, testeado). Responsive: rejilla de 5 columnas en `fr` con las
       proporciones del diseño; los nodos truncan su texto si el panel es estrecho.
    3. Avisos justo bajo la tarjeta. Primero, si la **elección de origen** del backend activo está
       pendiente (las notas vienen de otro repo/cuenta — `sync.md` "Origen del dir de notas"): la
       insignia de la tarjeta dice "Action needed" (estado `choice`), "Sync now" queda deshabilitado, el
       mapa pinta los enlaces discontinuos y sale el aviso ámbar con "Choose…" (`OriginPendingNotice`,
       reabre el `OriginChoiceDialog` de la titlebar). Después, los del proveedor: error, resultado del
       pull y, en Cloud, el bloque de claves (onboarding sin claves, "Unlocking…" en managed,
       formulario de desbloqueo e2ee).
    4. **"Security and data"** (Cloud) / **"Repository and data"** (GitHub): lista de filas
       (`SettingsListSection` + `SettingsRow` de `ui.tsx`). Cloud: cifrado estándar/privado (con
       "Switch to private/standard mode" y Lock en e2ee — los formularios de cambio de modo se despliegan
       en la propia fila), "Version history" (badge "Included") y la fila del CLI. GitHub: "Your
       repository" (no dice "privado": NoteFlow lo crea privado si no existía, pero uno existente
       conserva su visibilidad) → Open on GitHub, "History in Git" → `…/commits`, y la fila del CLI.
       En ambos, justo antes de la fila del CLI, la fila **"Local copies"** → "Open local copies"
       (`LocalCopiesRow`) cuando existe alguna copia de "Use only the notes from …"; y la fila del CLI
       deshabilita "Connect the CLI too" (con la explicación debajo) mientras la elección de origen está
       pendiente.
    5. **"Other providers"**: con Cloud activo y GitHub conectado, la fila GitHub Sync "Paused"
       (`GitHubPausedRow`: Mirror to GitHub con su ConfirmModal + Disconnect); con Cloud activo sin
       GitHub, la fila GitHub Sync "Not connected" (`GitHubNotConnectedRow`) → "View GitHub Sync" abre
       el detalle de GitHub **sin apagar Cloud**, en modo solo informativo (`GitHubSetup` con
       `cloudEnabled`: audiencia + puntos de la tarjeta del selector y el aviso "NoteFlow Cloud is in
       use — turn it off first, deletes nothing"; **sin** formulario ni botón de conectar, porque
       conectar GitHub con Cloud activo hace el pull inicial de `initiateDeviceFlow`, ver `sync.md`).
       Si Cloud se apaga desde fuera estando ahí, la vista pasa en vivo al setup normal. Qué fila sale
       lo decide `otherProviderRow` (`src/lib/syncOverview.ts`, testeado). Con GitHub activo,
       NoteFlow Cloud "Inactive" → "See NoteFlow Cloud" abre el detalle de Cloud (plan / inicio de
       sesión / Enable). Ambos detalles llevan "← Sync options" de vuelta a la vista general.
    6. **Pie** (`mt-auto`): texto de que apagarlo no borra nada (verificado: `disableCloudSync` solo
       pone `enabled = false`; `disconnectGitHub` solo borra la config local, ni notas ni repo) y el
       botón destructivo "Turn off NoteFlow Cloud" / "Disconnect GitHub" (sin confirmación, como antes).
       Al apagar Cloud se queda en su detalle (para reactivarlo); al desconectar GitHub, en su setup.
  - `SettingsIntent { offer: 'cloud' | 'bundle' }` (filas de Ajustes → Cuenta) abre directamente el
    detalle de Cloud (con el Bundle elegido para `'bundle'`) si Cloud no está activo.
  `CloudPanel` decide su layout por su propio status: `enabled` → vista general; si no → el detalle.
  Textos vía i18n `t.settings.cloud.*` + `t.settings.sync.*` (`localOnly`, `chooseIntro`,
  `choiceCloud`/`choiceGithub`, `haveCloud`, `backToOptions`, `githubTitle`,
  `badgePaused`/`badgeInactive`, y el grupo `overview.*` de la vista general).
- **El panel renderiza según `keysState` + cuenta:** sin sesión → el detalle del plan (`PlanDetail`,
  con el inicio de sesión inline en la caja); `no-keys` **sin entitlement `cloud`** → el mismo detalle
  (ver "Gating" abajo), sin onboarding;
  `no-keys` **con entitlement** → onboarding de elección de modo (dos cards, Estándar/managed
  preseleccionada) → botón directo `cloudSetupManaged`, o formulario de passphrase (input +
  confirmación, mínimo 8 chars) → `cloudSetup` → el **recovery code se muestra UNA vez** en un
  bloque ámbar que oculta el resto del panel hasta pulsar "I have saved my recovery code" (vive solo
  en estado local del componente, con botón Copy y aviso rojo de irrecuperabilidad); `locked` → un
  único input acepta passphrase O recovery (el backend distingue) → `cloudUnlock`; `unlocked` y
  activo → la vista general (arriba): `syncError` (rojo) bajo la tarjeta, cambios pendientes en su
  línea de datos (con ellos el resultado del pull no dice "Already up to date"; el panel re-lee el
  status también en cada `sync:push-state` idle, porque un push fallido no emite
  `cloud:status-changed`), Sync now (`cloudPull` → ciclo completo pull + drain, resultado tipo
  GitHub), Lock en la fila de cifrado y Turn off en el pie; `unlocked` sin activar → el detalle:
  "Sync disabled" + badge de modo, Enable (o el gate) y Lock.
- **Gating (decisión):** en la UI se gatean por entitlement `cloud` **el setup/onboarding** (estado
  `no-keys`) y **Enable sync** (estado `unlocked` + disabled). En ambos casos se muestra el MISMO
  bloque (constante `subscriptionGate` de `CloudPanel.tsx`, para que no se separen): el
  `PlanDetail` de Cloud (el Bundle como línea si falta también la entitlement `ai`; el cambio a Bundle
  si ya paga AI y es mejorable), precedido en el estado `unlocked` del mensaje "requires
  subscription"; un plan sin URL en `LEMONSQUEEZY_CHECKOUT_URLS` se queda en "Coming soon". El estado
  sin sesión del panel muestra ese mismo detalle. El setup se gatea porque **crear claves para una nube
  que no se puede activar no tiene sentido**, y no compromete la recuperación de datos: quien no
  tiene claves tampoco tiene nada subido. **Unlock/Sync now/Disable/Lock NO se gatean en la UI** (RLS
  solo bloquea escrituras), y los switches de modo managed↔e2ee tampoco. Pero **Sync now solo se
  renderiza con `status.enabled`**, y desde 2026-11 main **desactiva Cloud solo** en cuanto confirma
  (fetch fresco) que falta la entitlement `cloud` (§ 3, "Auto-activación…" punto 3): un caducado
  pierde el pull manual de la nube y no puede reactivar (Enable está gateado) hasta volver a
  suscribirse. Sus notas siguen en local (local-first) y el journal pendiente se conserva; lo único
  que no puede hacer es bajar cambios de otros dispositivos que no hubiera recibido antes. Con entitlements **desconocidas** (`!entitlementsKnown`) `subscriptionGate` es
  `PlanUnknownNotice` y ni el onboarding ni **Enable** se ofrecen (estado neutro: ni paywall ni
  activar a ciegas); la condición es `hasKnownEntitlement(account, 'cloud')`. Ojo: este gating es
  **solo de la UI del renderer** — los
  IPC `cloud:setup*` y la Edge Function `cloud-keys` siguen sin gate por entitlement (espejo de la
  RLS de `user_keys`). El IPC `account:open-checkout` acepta `'ai' | 'cloud' | 'bundle'` y
  `AccountStatus` expone `aiCheckoutConfigured` / `cloudCheckoutConfigured` /
  `bundleCheckoutConfigured`.
- **Exclusión mutua (visual):** la vista general la comunica (solo un backend activo; con Cloud
  activo GitHub es la fila "Paused" de "Other providers" — "owner/repo · settings kept" — y el nodo
  discontinuo del mapa, o la fila "Not connected" que solo lleva a su detalle informativo; con GitHub activo, Cloud sale "Inactive" con "Turning it on pauses GitHub
  Sync"). A la inversa, en el detalle de Cloud con GitHub conectado, Cloud desbloqueado pero no
  habilitado **y entitlement `cloud`** (o sea, justo cuando activar Cloud está al alcance), aviso de
  que activar Cloud pausará GitHub. El routing real sigue siendo `syncProvider.ts` — la UI solo lo
  comunica.
- Al abrir el panel de Cloud se llama `cloudRefreshKeysMode()` (detecta un cambio de modo hecho en
  otro dispositivo). Con Cloud activo, GitHub **no ofrece "Sincronizar ahora"** (su fila solo tiene
  "Espejar en GitHub" + "Desconectar").
- **Reactividad:** `CloudPanel` se suscribe a `onCloudStatusChanged` + `onAccountStatusChanged`;
  `SyncPanel` a `onCloudStatusChanged` (qué vista general toca); la tarjeta de estado, al status
  unificado vía `useActiveSyncStatus`. El estado *connected* de GitHub lo suben al padre por callback
  `GitHubSetup` (al conectar) y `useGitHubSync` (al desconectar, desde la vista general o la fila
  "Paused"): `sync:status-changed` solo se emite para el initial pull (`githubSync.onStatusChanged`)
  y en `sync:disconnect`, no al conectar.

### Cliente CLI (headless) — implementado

`cli/noteflow.js` incluye su propio cliente Cloud (grupo `noteflow cloud
login|logout|status|setup|push|pull`), sin dependencias (webcrypto + `fetch` de Node ≥18):

- **Sesión propia:** `settings.cliAccount = {email, userId, refreshToken}` (base64 plano, mismo
  trade-off que el token de GitHub del CLI; `chmod 0600` best-effort en POSIX). **Nunca comparte
  `settings.account`** con la app: GoTrue rota el refresh token en cada uso y compartir sesión los
  deslogearía mutuamente. El token rotado se persiste **antes** de usar el access token; un 400/401
  del refresh borra `cliAccount` ("Session expired"). Un access token por invocación (proceso
  one-shot, sin single-flight). Además del login interactivo hay uno **en dos pasos sin stdin**
  para agentes (`cloud login <email> --send-code` y luego `--code <código>`, v2.6.0; detalle en
  `patterns.md` § CLI). La única lectura de `settings.account` es la pista `desktopApp` de
  `status --json` (solo presencia de la sesión + email en claro, nunca el token).
- **Estado propio:** `settings.cliCloud = {enabled, pullSeq, lastSync, userId, pendingUpserts, forceUpserts, heldUpserts, pullRetry,
  basesBootstrapped, basesBootstrapPending}` (más un `pullCursor` legado hasta el primer pull por seq; las
  bases por fichero van aparte, en `cli-cloud-state.json`, ver "Fusión en tres vías" abajo) — cursor/lastSync del CLI, independientes de
  `settings.cloudSync` (cada cliente reconcilia por su cuenta). `userId` es el **dueño** de ese
  cursor y sobrevive al `logout` (que borra `cliAccount` pero conserva cursor/lastSync/userId): un
  re-login con la **misma** cuenta retoma incremental; con **otra** cuenta `cliCloudForUser`
  descarta `pullSeq`/`pullCursor`/`lastSync`/`pendingUpserts`/`forceUpserts`/`pullRetry` y los flags de bootstrap (y `bindCliCloudToAccount` borra `cli-cloud-state.json`) → el siguiente pull es completo (un watermark ajeno
  saltaría, por `seq > pullSeq`, todas las filas de la cuenta nueva por debajo de él). Se aplica en `cloud login` (antes del pull automático) y al inicio de todo pull/reconcile
  Cloud (`bindCliCloudToAccount`).
  - **Dueño desconocido** (estado de antes de guardar `userId`): en `cloud login` se toma como dueño
    el `userId` de la sesión anterior si seguía abierta (re-login sin logout) → reinicia solo si es
    otra cuenta. Si no hay sesión anterior (o en un pull con sesión ya activa) se **adopta** la
    cuenta actual **sin** reiniciar. Motivo: reiniciar no es gratis — sin ningún estado el pull filtra
    `deleted=eq.false`, pierde los tombstones antiguos (las notas borradas en otro sitio se quedan en
    disco) y el siguiente push las **resucita** en remoto (upsert `merge-duplicates` con
    `deleted=false`). Adoptar solo falla para quien cambió de cuenta antes de esta regla, y el coste
    es esconder notas antiguas (intactas en remoto), no destruir datos. Nada más queda ligado a la cuenta en disco: la DEK, las claves por
  nota y el access token viven solo en memoria del proceso. La app de escritorio hace el mismo
  reinicio con `settings.cloudSync.userId` (ver "Dueño de la cuenta" en "Sync engine").
- **Origen del dir de notas (CLI 2.14.0):** identidad `{kind:'cloud', userId: cliAccount.userId,
  email}` frente a `settings.syncOrigin.cloud` (compartido con la app en Windows; espejo puro y regla
  en `sync.md` § "El CLI con GitHub" y § "Origen del dir de notas"). Sin `syncOrigin.cloud` el origen
  se **siembra** con el dueño previo (`cloudOriginSeed`: `settings.cloudSync.userId` de la app, si no
  `cliCloud.userId`, si no —en `cloud login`— el `userId` de la sesión anterior, el mismo
  `presumedOwner` de `cliCloudForUser`) y se persiste antes de decidir; sin ninguno se adopta la cuenta
  que entra. Regla de `notesDir` (en `sync.md` § "El CLI con GitHub"): un registro de otro dir de
  notas no se usa ni se reescribe y, con `NOTEFLOW_NOTES_DIR` distinto del dir por defecto, **no** se
  siembra ni se escribe nada (el estado Cloud de settings es del dir por defecto). ⚠️ Residual (solo en
  el CLI — divergencia conocida y aceptada con la app): sin `syncOrigin.cloud` todavía (settings
  anteriores a CLI 2.14.0), un `cloud login` a otra cuenta **bajo override** deja la puerta abierta y
  `bindCliCloudToAccount` reescribe `cliCloud.userId` con la cuenta nueva: se pierde la fuente de la
  siembra y, al volver al dir por defecto (sin `cloudSync.userId` de la app), la cuenta nueva se adopta
  sin preguntar. Estrecho (cambio de cuenta bajo override antes de que ningún sync del dir por defecto
  haya escrito el registro). La app cierra su caso equivalente grabando al dueño que se va como origen
  **del dir por defecto** antes del reset, también desde un override (`bindCloudSyncToAccount`; `sync.md`
  § "Un registro por dir de notas"); el CLI no persiste esa siembra antes de su bind. Otra cuenta + notas
  sincronizables ⇒ puerta cerrada (`evaluateCloudOrigin`): ni pull
  (`cloudPullNow`/`cloudEnsureReconciled` lanzan), ni push (`cmdCloudPush`/`cmdCloudPull` y `history
  --restore` —este antes de cualquier petición; listar, `--show` y `--dry-run` sí— salen con exit 1; `syncPushNoteFiles` y los borrados se quedan en local con `Not synced to
  NoteFlow Cloud` / `Not deleted on NoteFlow Cloud`) y, sobre todo, **ni `bindCliCloudToAccount`**: la
  puerta va antes, así el cursor y las bases de la cuenta anterior siguen intactos y `cloud logout`
  cancela sin perder nada. `cloud login` a otra cuenta (`finishCloudLogin`) guarda la sesión, activa
  `cliCloud.enabled`, informa de las claves y **no** hace ni el reseteo ni el pull: explica y sale con 0.
  Adopción estricta (`adoptCloudOrigin`, mismo orden que la de GitHub): settings legible → borrar
  `cli-cloud-state.json` propagando errores (`cli-cloud-base-content/` best-effort: queda sin
  referencias y la poda de un pull lo limpia) → **una** escritura de settings con `cliCloud =
  cliCloudReset(…)` (el reseteo de `cliCloudForUser` al cambiar de cuenta, extraído) y `syncOrigin.cloud
  = {userId, email, notesDir}`; rechaza si `cliAccount` cambió entretanto. ⚠️ Residual: si falla esa
  escritura de settings tras borrar `cli-cloud-state.json`, el origen sigue siendo el anterior y la puerta
  cerrada, pero `cliCloud.basesBootstrapped: true` queda sin bases (sin bootstrap, las subidas de esas
  notas caen a la regla por timestamp hasta el siguiente pull que las fije). Resolver: `cloud login
  --merge` (solo en el paso `--code` o interactivo; con `--send-code` es error),
  `noteflow origin merge` (con Cloud activo en el CLI) o `cloud logout`. `cloud status --json` lo
  muestra en `cloud.origin`.
- **DEK por invocación, jamás cacheada en disco** (ni la passphrase): managed → `cloud-keys/unlock`
  en cada run; e2ee → passphrase de `NOTEFLOW_CLOUD_PASSPHRASE` o prompt interactivo con eco oculto
  (un input de 30 chars normalizados del alfabeto se trata como recovery code). En e2ee la máquina
  no debe custodiar la clave — ese es el contrato del modo privado en una caja headless.
- **`cloud setup` = solo managed** (deposita la DEK en la Edge Function; 409 si ya hay claves); el
  setup e2ee (recovery code una vez) es exclusivo de la app de escritorio.
- **Crypto y mapeo = puertos 1:1 de `cloudCrypto.ts`/`cloudSyncLogic.ts`** (params idénticos;
  espejo `CLOUD_METADATA_FILES` con los **7** json de raíz — el `METADATA_FILES` de GitHub del CLI
  tiene 5, sin `templates.json` ni `snippets.json`; también espeja `CLOUD_MERGEABLE_METADATA`, sin test que lo compare). Interop verificada por round-trip contra los módulos compilados
  de `dist-electron/`. Cuando se importa como módulo (`require`), el CLI exporta esas funciones
  puras para tests.
- **Prioridad Cloud sobre GitHub** (espejo de `syncProvider.ts`): con `cliCloud.enabled` + sesión,
  `noteflow push/pull/status` y el sync automático por comando (`syncPushNoteFiles`, borrados)
  van a Cloud y NO tocan GitHub. Borrados = tombstones `PATCH deleted=true` con fallback a `DELETE`
  físico en 403; un 403 en un upsert corta el push completo con el mensaje de suscripción. El
  listado de `noteflow delete` (`cloudListRemotePaths`) pagina por keyset igual que la app
  (`collectSeqPages`, paridad en `tests/cli/cloudInterop.test.ts`).
- **Journal mínimo (`cliCloud.pendingUpserts`):** el CLI no tiene cola de reintentos (cada subida
  es síncrona dentro del comando), pero sí recuerda las subidas **fallidas**: `syncPushNoteFiles`,
  `cloud push` y la re-subida del pull añaden los relPaths que no llegaron al servidor y los quitan
  cuando suben bien (`nextPendingUpserts`, puro). Hace falta porque el hueco B existe igual: la
  siguiente subida OK de **otra** nota mueve `lastSync` por encima de la edición fallida (y eso se
  mantiene: no avanzar `lastSync` reabriría el bug de resurrección que ese bump evita). En el pull:
  - tombstone del **ancla** con alguna subida pendiente bajo `<dir>/` (`pendingUnderDir`, espejo de
    `shouldDeletionRuleSkipDir`) → la nota **no** se borra y, tras guardar el cursor, se re-sube la
    carpeta entera (resurrección intencionada, como la app); si la re-subida falla, se informa
    ("Run 'noteflow push' to retry") y sigue pendiente. **Toda la carpeta se marca pendiente en la
    MISMA escritura que avanza `pullSeq`** (sobre la lista leída en ese momento, no la del inicio del
    pull, para no perder fallos que registre otro proceso del CLI): si la re-subida se interrumpe
    (Ctrl-C, cuelgue), el tombstone ya no vuelve a llegar y solo ese registro mantiene la carpeta
    protegida y hace que `noteflow push` la re-suba entera — espejo de `requeueDirForUpload` de la
    app, que la apunta en el journal antes de guardar `pullSeq`;
  - tombstone de una **sección suelta** pendiente (`isPendingUpsert`, espejo de `hasPendingUpsert`) →
    se salta;
  - **subidas condicionadas** (ver también "Fusión en tres vías" abajo): las filas de nota van primero
    por la v2 (`cloud_upsert_file_v2`, con la base del fichero), 404/`PGRST202` → la 0011
    (`cloud_upsert_file`) el resto de la invocación y, si tampoco existe, upsert directo (cada
    fallback avisa una vez por invocación); la re-subida de la carpeta conservada tras un tombstone va
    **forzada**; una subida
    rechazada (stale) se informa como `not uploaded: a newer version is on NoteFlow Cloud — run
    'noteflow pull', then 'noteflow push'` (`STALE_UPLOAD_HINT`, el mismo remedio que el aviso de
    GitHub; no como fallo), no bumpea `lastSync` y queda en `pendingUpserts`. Cuando el
    pull aplica una carpeta **entera** (y pide también sus secciones listadas con subida pendiente)
    o deja una sección igual al servidor, quita esas entradas de `pendingUpserts`
    (`dropReconciledPending`, en la misma escritura que avanza `pullSeq`);
  - **retry set** (`cliCloud.pullRetry`, mismas funciones puras que la app: `mergeRetryRows`,
    `nextPullRetry` con los mismos topes, `countDroppedRetries`), escrito con `pullSeq`. `noteflow push`
    **se salta** las notas con filas en el retry set (`dirsPendingRetry`: pueden estar a medio
    aplicar, ancla nueva + sección vieja; subirlas mandaría la sección vieja con el `updated` nuevo) y
    lo avisa — espejo de los upserts que la app marca stale antes de aplicar;
  - **subida forzada persistida** (`cliCloud.forceUpserts` ⊆ `pendingUpserts`): los ficheros de una
    carpeta conservada tras un tombstone se apuntan en la misma escritura que avanza `pullSeq`; la
    re-subida del pull, `noteflow push` y la subida por comando los suben **forzados** hasta que
    llegan (si no, una re-subida fallida se reintentaría condicionada y quedaría stale para siempre).
    Sale al subir bien, al reconciliar la carpeta y al cambiar de cuenta;
  - **metadatos (paridad de I7):** mismo `planMetadataPull`/`mergeMetadataById` que la app — en el
    primer reconcile (sin `lastSync`) copia el json local a
    `<dir de ajustes del CLI>/cloud-metadata-backups/<ISO>/` antes de sobrescribirlo y escribe la
    unión por `id` (prefiriendo lo remoto) de `groups`/`folders`/`templates`; con una subida fallida
    pendiente de ese json, unión prefiriendo lo local (o se conserva lo local) y sigue pendiente;
  - **no replicado:** la regla "todas stale ⇒ borrar" del tombstone del ancla — `pendingUpserts` del
    CLI no distingue subidas rechazadas (stale) de fallidas, así que conserva la carpeta como antes;
  - al empezar se descartan las entradas cuyo fichero local ya no existe (no protegen nada).
  `noteflow push` es el reintento (sube lo pendiente + lo que difiere de su base, ver abajo, y limpia
  lo que llega). Se borra al cambiar de cuenta
  (`cliCloudForUser`, como `pullSeq`). Paridad con los guards de la app en
  `tests/cli/syncState.test.ts`; la de subidas condicionadas, retry set y cambio de cuenta en
  `tests/cli/cloudConditional.test.ts`.
- **Fusión en tres vías por fichero (paridad con la app, 2026-11-04).** Mismo diseño que "Fusión en
  tres vías por fichero" del Sync engine, con estas piezas propias del CLI:
  - **Bases** `{seq, hash}` por relPath en **`<dir de ajustes del CLI>/cli-cloud-state.json`**
    (`{userId, bases, floors?}`; `floors`: ver "Base adoptada de la app"), **no** en `settings.json` (crece con el corpus y en Windows ese fichero
    lo comparte la app; mismo criterio que `cli-github-state.json` y que la app, que las guarda en
    `cloud-sync-state.json`). Un fichero con otro `userId` (o ilegible) se lee vacío. Los cambios se
    acumulan en memoria (`setCliCloudBase`) y `flushCliCloudBases` **re-lee el fichero y aplica solo
    los de esta invocación** (otro proceso del CLI puede haber escrito), tmp + rename. En el pull el
    flush va **antes** del `patchCliCloud` que avanza `pullSeq` (si falla, el pull no avanza nada); en
    las subidas es best-effort con aviso (la subida ya llegó; una base perdida solo da un `stale`
    espurio que el pull resuelve con *adopt*). Mismos sitios que la app para registrar/borrar:
    escritura o disco idéntico en el pull (también ramas históricas wholesale/por secciones y ancla
    idéntica), subida aceptada por la v2, borrado al aplicar un tombstone/borrar la carpeta
    (`noteflow delete` incluido) o tras una subida sin seq. Cambio de cuenta: `bindCliCloudToAccount`
    borra el fichero y `cliCloudForUser` quita `basesBootstrapped`/`basesBootstrapPending`.
  - **Espejos puros** (JS, comentario "Pure mirror of …", exportados para tests): `hashForBase`,
    `classifyBaseUpsert`, `planFileReconcile`, `mergeAnchors` (+ `chooseAnchor`,
    `withKeptLocalSections`, `anchorsNeedWholeCopy`), `planThreeWayDir` (+ `planLegacySection`),
    `filesNeedingCatchUp`, `needsBasesBootstrap`, `planPullQuery(c, {bootstrapBases})`,
    `synthesizeBootstrapBases`, `parseBootstrapPending`/`nextBootstrapPending`, `buildConflictCopy`
    con `onlySections`. **El CLI no tiene librería YAML**: el `note.md` se edita como **bloques de
    texto de primer nivel** (`parseAnchorFm`: línea `clave:` + continuaciones indentadas; items de
    `sections:` con sus campos `id`/`file`/`aiHidden`). Los bloques no tocados conservan su texto; los
    reescritos (`sections`, `updated`, `tags` como lista flow con comillas JSON, `favorited: true`)
    cargan con js-yaml a los mismos datos que el re-dump de la app. Lo que no entiende (clave
    duplicada, línea no-clave en columna 0, `sections` en estilo flow) cuenta como **ilegible** =
    error de YAML en la app (ancla en conflicto → copia de la carpeta entera). Paridad en
    `tests/cli/cloudThreeWay.test.ts`: rejilla de 10×10 variantes local×remota (editar/borrar/añadir
    secciones, `aiHidden`, favorito, tags, título; anclas escritas por la app **y** por el CLI;
    con/sin pendientes; los dos órdenes de `updated`) comparando `planThreeWayDir` del CLI con el de
    la app (el `note.md` por lo que carga js-yaml).
  - **Journal = `pendingUpserts`.** En `planThreeWayDir`: `pendingUpserts` = sus entradas bajo la
    carpeta **y** `staleUpserts` = las mismas (el CLI no tiene drain: lo que deba subir lo sube el
    propio pull), `copiedUpserts`/`pendingDeletes`/`inFlightHashes` vacíos (no hay flag de dedupe,
    borrados en cola ni subidas en vuelo: el CLI es síncrono). `settle` → `reconciledPaths`
    (`dropReconciledPending`, tras aplicar la carpeta sin error); `upload` → se apuntan en
    `pendingUpserts` (y las forzadas en `forceUpserts`) en la **misma** escritura que avanza `pullSeq`
    y se suben después con `cloudPushFile` (base = la seq recién reconciliada; un fichero que ya estaba en
    `forceUpserts` sube **forzado** venga por donde venga, como el `force` que conserva el journal de la
    app); lo que llega sale de
    las listas, lo `stale` queda con el mensaje de siempre. **Lo que llega se cuenta** (CLI 2.14.1):
    `cloudPullNow` devuelve `uploaded` (ficheros de este bloque subidos bien; no las carpetas
    conservadas sobre un tombstone ni las copias de conflicto, que ya tienen su línea) y
    `cmdCloudPull` imprime, tras su `Done: N pulled, D deleted, E errors` (formato intacto) y solo si
    es > 0, `Uploaded N files with pending local changes` (`1 file` en singular). Sin esa línea, un
    `Done: 0 pulled` tras un rechazo parecía "sigue sin subir" (`pulled` solo cuenta carpetas cuyo
    disco cambió). **Drain del pull:** las entradas pendientes
    de la carpeta que el lote no tocó (sección editada offline cuya fila no se movió) también se
    suben ahí (secciones antes que el `note.md`), equivalente al drain que la app ejecuta justo
    después del pull.
  - **Pull (`cloudPullNow` → `cloudReconcileDirThreeWay`):** rama de tres vías cuando la carpeta
    existe en local y su `note.md` tiene base (o hay contexto de bootstrap), **después** del tombstone
    del ancla (que sigue con su lógica: `pendingUnderDir` → conservar y re-subir forzado) y de "carpeta
    local inexistente" (wholesale, que ya registra bases). Pide antes de escribir las secciones listadas
    por el ancla remota que faltan en disco (o pendientes sin base) — fallo → `abortPull` —; copia
    primero (red de seguridad: solo las secciones no fusionables con `writeConflictCopyDir(dir,
    copySections)`, o la carpeta entera si las anclas no se pueden fusionar; imprime `Conflict: local
    changes kept as "…"` y la sube como las demás copias), borrados, escrituras (secciones primero —
    las fusionadas por líneas con `mergeSectionText`, diff3 con `cli-cloud-base-content/` —, `note.md`
    el último), bases; con marcas imprime `Merged with conflicts: "<título>" — both versions kept, look
    for the ⚠️ markers`.
  - **Subidas:** `cloudPushFile` usa la v2 con `p_base_seq = cliCloudBase(rel)?.seq ?? null`
    (número → nueva base con el hash de lo subido; `null` → `stale`; fallback 0011 → base borrada;
    forzadas y json sin cambios). **Qué se sube** (`cloudFilesToUpload`): un fichero pendiente
    siempre; con base, solo si su hash difiere de la base (`filesNeedingCatchUp`); sin base, siempre
    (regla anterior). La **subida por comando** (`syncPushNoteFiles`) sube además el `note.md` siempre
    (lleva el `updated` nuevo, como cada guardado de la app; `touch` depende de ello) — necesario
    porque `writeNoteFolder` reescribe **todas** las secciones y antes subía las no tocadas encima de
    versiones remotas más nuevas. Además **apunta en `pendingUpserts` lo que va a subir antes de
    cualquier petición** (journal primero): un primer reconcile / bootstrap que corra entre medias ve
    la edición como cambio local pendiente (conserva o copia, nunca pisa) y una subida interrumpida la
    reintenta `noteflow push`. `noteflow push` = catch-up (solo lo pendiente o distinto de la base;
    imprime `(N unchanged since the last sync)`) + json de metadatos como antes.
  - **Bootstrap** (`needsBasesBootstrap(cliCloud)`, flag `cliCloud.basesBootstrapped` en la misma
    escritura que `pullSeq`; carpetas fallidas en `cliCloud.basesBootstrapPending`, mismos helpers
    puros): `cloudEnsureReconciled` lo trata como la **puerta de pull inicial** — antes de la primera
    subida (comando o `noteflow push`) tras actualizar, corre ese pull completo (`One-time Cloud sync
    upgrade: reconciling every note file by file…`). Contexto: `seenSeq` = `pullSeq` previo,
    `retryKeys` = el retry set, `lastSyncMs` = `lastSync` del CLI. **Ediciones no apuntadas** en el CLI
    = `note.md` fuera de `pendingUpserts` con `updated` > `lastSync` del CLI (lo escribió la app
    —mismo dir de notas en Windows/Linux—, un editor externo o un `touch` previo sin red): contenido
    desconocido → idéntico = adopt, distinto = copia, nunca se pisa.
  - **Desviaciones / residuales del CLI:** sin flag `conflictCopied`, un aplicado que falla a medias
    tras crear una copia (red de seguridad) puede **copiar otra vez** en el reintento (como las
    ediciones no apuntadas en la app). Antes del bootstrap no hay bases: un `touch` (pasa todas las
    secciones) apunta todas como pendientes → una sección que el otro dispositivo cambió y este no tocó
    se fusiona en dos vías sin contenido de base (con una sola línea cambiada, sale con marcas ⚠️;
    conservador; `set`/`add` solo apuntan la sección escrita y fusionan limpio). Cuando el
    CLI reescribe un `note.md` en **su** formato (`serializeNoteMd`: comillas, `tags` en flow; desde
    2026-11-17 conserva `expiresAt`, antes lo quitaba), el hash del ancla cambia aunque no haya edición real: frente a la app, la rama
    "ambos cambiaron" (base = ancla remota + OR de `aiHidden`/`favorited` + unión de `tags`) corre
    más a menudo — conservador (no pierde contenido de secciones; ver la fusión de campo limitada en
    los residuales de "Fusión en tres vías"). Un `note.md` con YAML que el lector de bloques no
    entiende con seguridad (item de `sections` en flow, comentario tras un valor que lee, campo
    repetido, `tags` en flow multilínea o sin cerrar, contenido anidado bajo `id`/`file`/`aiHidden`)
    es ilegible → en conflicto, copia de la carpeta entera (la app fusionaría algunos de esos
    casos); nunca una fusión que pierda una sección o un `aiHidden`. Las
    subidas por comando sin bootstrap y **sin red** se quedan apuntadas y el bootstrap corre en el
    siguiente comando con red. Escenarios extremo a extremo (servidor en memoria con la semántica de
    0011/0014 tras un mock de `fetch`, cripto y ficheros reales) en
    `tests/cli/cloudThreeWayPull.test.ts`.
- **Base adoptada de la app (Cloud, CLI 2.26.0)** — el equivalente del arreglo de GitHub (`sync.md`
  § "Base adoptada de la app"). Caso real: el móvil sube R1, la app lo baja, el móvil sube R2 y la base
  del CLI sigue en O: local = R1 ≠ O con seq nueva ⇒ `conflict`, fusión contra O (marcas ⚠️ o líneas
  duplicadas, resubidas). Si el fichero local es **exactamente** (`hashForBase`) la base de la app
  (`bases` de su `cloud-sync-state.json`, **solo lectura**) y `app.seq` es mayor que todo lo que conoce
  el CLI del fichero, no hay cambio local: esa base sustituye a la del CLI **solo en esa fusión**
  (`cloudEffectiveBases` → `adoptAppCloudBases`, dentro de `cloudReconcileDirThreeWay`) ⇒ `apply` de R2.
  No hace falta el contenido de la base (no hay diff3) y lo que se persiste es la base normal, la fila
  aplicada. `seq` sale de una secuencia global de Postgres (0008): crece también con tombstones y
  restauraciones y no se reutiliza al borrar filas, así que con ella basta, sin los sellos de GitHub.
  Con la app por detrás (`app.seq` ≤ la del CLI), volver a su versión sigue siendo un cambio local. Una
  subida del CLI no deja la base atrás: la v2 solo escribe si la fila sigue en la base, de modo que si
  el proceso muere antes del flush, cualquier base mayor de la app ya incluye esa subida. Lo que el
  **pull** escribe y no llega a apuntar lo cubre `floors` (`cli-cloud-state.json`: rel → seq que se va a
  aplicar, guardada **antes** de tocar el disco, `raiseAppAdoptionFloors`; se quita cuando la base la
  alcanza). Es lo que haría la propia app con esa fila.
  - **Cuenta:** el fichero de estado de la app no la lleva; su dueño es `settings.cloudSync.userId` (lo
    resetea a la vez que el estado). Tienen que coincidir ese, el `account.userId` de la app,
    `cliAccount.userId`, `cliCloud.userId` y `syncOrigin.cloud.userId`, que además no puede ser `stale` y
    debe ser de **este** dir de notas (`readDesktopCloudState`; en macOS/Linux, el settings de la app).
  - **No se adopta** (todo como antes): Cloud apagado en la app; sin `pullSeq`/`lastSync`/
    `basesBootstrapped` (primer pull o bootstrap pendientes); estado ausente, ilegible, a medio escribir
    o con `version` ≠ 1; carpeta en el `pullRetry` o el `basesBootstrapPending` de la app; op de la app
    sobre el fichero o la carpeta (para el `note.md`, sobre cualquiera de la carpeta); ruta en
    `pendingUpserts`/`forceUpserts` del CLI; bootstrap del CLI; ruta sin base en el CLI, ausente aquí o
    con tombstone; hash de base que no es un sha-256 (`''`, `unknown`); fila no más nueva que la base de
    la app; sección que el `note.md` remoto del lote no lista; `note.md` si falta aquí una sección con
    base, o si el remoto deja de listar una que sigue en disco, sin su tombstone en el lote; nota
    cifrada con cualquier otro cambio en la carpeta.
  - **Push:** subir R1 con la base O daba `stale` y lo dejaba pendiente (= cambio local para el pull). Las
    subidas de puesta al día (`cmdCloudPush`, `touch`, la previa a `history --restore`: opción `catchUp`)
    ya no mandan lo que la app reconcilió (`holdAppSyncedUploads`); lo que un comando escribe a propósito
    sube siempre. Se apunta en `cliCloud.heldUpserts` (rel → seq de la base del CLI; caduca cuando esa
    base se mueve) con un único fin: ante un tombstone de la nota protege la carpeta igual que el
    pendiente al que sustituye, para que no se borre nada que antes no se borraba.
  - **Residuales:** un fichero editado **encima** de lo que bajó la app (p. ej. `task` sobre R1 sin
    `pull` previo); lo que ya estuviera en `pendingUpserts`; secciones que el CLI nunca sincronizó; filas
    leídas antes de una subida de la app que cae a mitad del pull (fusión falsa, como antes); una carpeta
    cuyo aplicado falló tras subir el `floor` (ídem); el `note.md` de una orden que escribe en la nota
    (sube siempre: si sale `stale` queda pendiente y se fusiona como antes). Como en la app: si alguien
    revierte un fichero por fuera entre que la app lo escribe y persiste sus bases (final de su pull, o
    se cierra antes), la reversión no cuenta como cambio. Con la base de datos restaurada a una seq
    anterior, el push no manda lo que la app dio por reconciliado (tampoco la app). Con **Cloud pausado**
    (app y CLI con base R1 y O), si otro canal (GitHub) trae X, X también está en Cloud y el local vuelve
    exactamente a R1, al reactivar entra X: ninguna base registró que X pasó por este disco (la app
    hace lo mismo). Y una subida forzada (nota conservada ante un tombstone) cuya base no se pudo
    guardar sigue en `pendingUpserts` (ya no en `forceUpserts`: llegó, y otra subida sin condición pisaría
    lo posterior) hasta que el siguiente pull reconcilie su fila.
  - Tests: `tests/cli/cloudAppBases.test.ts`.
- **Gate de pull inicial:** sin `pullSeq`, `pullCursor` ni `lastSync` (nunca reconciliado), el
  primer push ejecuta antes un pull automático ("First Cloud reconcile…") — un disco viejo no machaca
  un remoto más nuevo. Pull incremental idéntico al de la app (keyset por `seq` con los mismos tres
  modos de `planPullQuery`, ancla decide, regla de secciones sueltas, regla de borrado
  `updated <= lastSync` + los guards de `pendingUpserts`, ver "Journal mínimo" —,
  watermark = `nextPullSeq`); paridad fijada en `tests/cli/cloudInterop.test.ts`.
  `noteflow cloud status --json` expone `pullSeq` (y `pullCursor`, legado, `null` tras el primer pull
  por seq).
- **Pull tras `cloud login`:** solo con claves **managed** (la DEK se desbloquea sin prompt) el login
  encadena un `cmdCloudPull()` best-effort — un fallo se reporta (`Run 'noteflow pull' to retry`)
  sin invalidar la sesión ya guardada; `--no-pull` lo omite. Con **e2ee** o sin claves no hay pull
  (pediría la passphrase en mitad del login).

### Historial de versiones (migraciones 0016 + 0017) — implementado

Cada fichero sincronizado con Cloud (en la práctica, cada **sección** de una nota y su `note.md`)
guarda versiones anteriores que el usuario puede ver, comparar con la actual y restaurar. Es la
ventaja de Cloud frente al GitHub Sync gratuito en este terreno: historial **por sección, dentro de la
app y restaurable**, frente a los commits en bruto del repo de GitHub.

**Modelo de datos** (`public.file_versions`, 0016):
```
file_versions(id identity PK, user_id → auth.users on delete cascade, path_key, path_ct,
              content_ct, key_ct, updated_at, seq, size, reason, created_at)
+ índice único (user_id, path_key, seq)   -- 0017; sustituye al (user_id, path_key, seq desc) de la 0016
+ índice (created_at)                     -- purga por retención
```
- `path_ct`, `content_ct`, `key_ct`: **copia literal** de la fila de `files` sustituida (mismos blobs
  cifrados; el servidor no descifra nada, también con e2ee). El cliente las descifra igual que una
  fila de `files` y comprueba que el `path_key` de la fila es el del fichero.
- `updated_at` = hora de EDICIÓN de ese contenido (la de la fila sustituida); `created_at` = cuándo
  se sustituyó (la usan la ventana de 10 min y la retención); `seq` = la `seq` (0008) de la fila
  sustituida, orden fiable de versiones; `size` = `octet_length(content_ct)` (el cliente estima los
  bytes de texto a partir de él).
- `reason`: `edit` · `delete` · `shrink` · `manual` (0017).
- **Fuera de Realtime** (no está en la publicación de la 0006): se lee bajo demanda.

**Reglas de captura** — trigger `files_capture_version` (`AFTER UPDATE … FOR EACH ROW`, `security
definer`, `search_path = ''`), con la condición `old.deleted = false and old.content_ct <> '' and
old.content_ct is distinct from new.content_ct`:
- `edit`: edición normal, **como mucho una por fichero cada 10 min** (una ráfaga de autoguardados
  deja una sola versión: el contenido de antes de la ráfaga).
- `delete`: **siempre** antes de un tombstone (`deleted = true`), ignorando la ventana.
- `shrink`: **siempre** antes de una reducción grande (contenido nuevo < la mitad **y** ≥ 1 KiB
  menos): vaciados y recortes accidentales. Las reducciones pequeñas cuentan como `edit`.
- `manual`: la RPC `cloud_snapshot_file` (abajo).
- No generan versión: un INSERT sin conflicto (fichero nuevo), resucitar un tombstone (no hay
  contenido que guardar), los cambios que no tocan `content_ct` ni los DELETE físicos.
- Serialización: cuando corre el trigger ya está tomado el advisory lock por usuario de la 0008, así
  que la ventana y la poda no tienen carreras ni deadlocks nuevos.

**Límites** (por fichero = `(user_id, path_key)`): **30 días** de retención, **100 versiones** y
**20 MB** (suma de `size`); se podan las más antiguas y la más reciente se conserva siempre, aunque
ella sola pase de 20 MB. La retención vive en `public.file_versions_retention()` (la usan la RLS y la
purga, así no pueden divergir); 100 / 20 MB en `public.file_versions_prune(uuid, text)` (0017, la
comparten trigger y RPC); 10 min y 1 KiB en el `declare` de `files_capture_version()`. Cambiar un
límite = migración nueva con `create or replace function` (runbook en `supabase/README.md` § 7.1).

**Acceso, retención y purga:** RLS de **solo lectura**: una única política `select` para
`authenticated` con `auth.uid() = user_id and created_at > now() - file_versions_retention()`; sin
políticas ni grants de escritura (solo escriben el trigger, la RPC, la purga y las cascadas). La
retención la aplica la RLS **al leer**; el borrado físico es `public.purge_file_versions()` (service
role, devuelve cuántas borró), que **la migración no programa**: ⚠️ **a 2026-11-15 sigue sin
programar** (`pg_cron`, runbook § 7.1 paso 4). Mientras tanto lo caducado no se ve pero ocupa
espacio. `delete-account` borra `file_versions` justo después de `files` (y la cascada desde
`auth.users` también).

**Captura antes de restaurar: RPC `cloud_snapshot_file(p_path_key)` (0017).** Restaurar es, para
el servidor, una edición normal: dentro de la ventana de 10 min el trigger no guardaría el texto que
la restauración sustituye. Los clientes llaman antes a `POST /rest/v1/rpc/cloud_snapshot_file`
`{"p_path_key": …}`, que copia la fila **viva** del propio usuario a `file_versions` con `reason =
'manual'` y aplica la poda. Devuelve `true` (también si esa `seq` ya estaba guardada: es idempotente
por el índice único y el `on conflict do nothing`, que también usa el trigger) o `false` (no existe
o es un tombstone). Es `security definer`: comprueba a mano `auth.uid()` y la misma entitlement que
el insert de `files` (`cloud`/`bundle` `active`; si no, 42501 → 403) y toma el mismo advisory lock.
EXECUTE solo para `authenticated`. Contra un servidor sin la 0017 → 404 `PGRST202`.

**Por qué se captura en el servidor** (y no con inserts desde el cliente, como preveía el diseño
inicial): vale para **todos** los clientes —escritorio, CLI, móvil y versiones antiguas— sin que
hagan nada, no depende de que un dispositivo conserve la copia y un cliente no se la puede saltar.
Coste: como mucho una escritura extra cada 10 min por fichero (más los `delete`/`shrink`).

**Clientes:**
- **Escritorio** (proceso main, `electron/cloudVersions.ts` + lógica pura en
  `electron/cloudVersionsLogic.ts`; IPC `cloud:versions-list` / `cloud:versions-get` /
  `cloud:versions-snapshot`, ver `architecture.md`): lista (máx. 200, `seq desc`), descifra una
  versión y, antes de capturar, sube lo pendiente de ese fichero con
  `cloudSync.flushPathForSnapshot` (ver `sync.md`). Leer no exige `cloudSync.enabled`; capturar, sí.
  Panel en `src/components/VersionHistory/` (lógica pura en `src/lib/versionHistory.ts`;
  restauración en `src/lib/sectionRestore.ts`, ver `patterns.md`). UX en la skill `noteflow-features`.
  Cada versión muestra **las dos horas**, `editedAt → savedAt` (`versionTimeRange`): solo `editedAt`
  confundía, porque la versión creada al editar a las 16:13 lleva la hora en que se escribió el texto
  **anterior** (p. ej. 11:25). La agrupación por días y el nombre de "Restore as new section" siguen
  usando `editedAt`.
- **CLI** (v2.13.0): `noteflow history <título> [sección] [--show n | --restore n [--force]
  [--dry-run]] [--json]` (ver `patterns.md` § CLI). Si no consigue capturar antes, no restaura salvo
  con `--force`.
- **Móvil:** el servidor ya captura sus ediciones; la app móvil aún **no** muestra el historial.

**Alcance v1 y lo que queda fuera:** solo notas normales sincronizadas con Cloud, desde la ventana
principal. Sin historial en la app ni en el CLI: notas con contraseña (se sincronizan y el servidor
guarda sus versiones, pero ningún cliente las expone), `localOnly` (no se suben), notas vinculadas
(fuera del dir de notas) y ventanas sticky. El historial va atado al relPath: **renombrar la nota
(su carpeta) deja de mostrar el historial anterior**. Tampoco hay restaurar por id en el CLI (los
índices se desplazan si llega una versión nueva), historial de notas enteras borradas, diffs en el
servidor (con e2ee no podría haberlos) ni UI en el móvil.

**Despliegue:** 0016 y 0017 **aplicadas en producción el 2026-11-15** (en ese orden, antes de
publicar ningún cliente que las use) y `delete-account` redesplegada (versión 4, borra
`file_versions`); probado de punta a punta contra el servidor real. Pendiente del operador:
programar la purga con `pg_cron`. La política de privacidad (`/privacy`) ya recoge la retención de
30 días.

### Futuro (no-foco, solo dejar la puerta abierta)
- **Historial de versiones:** ✅ implementado (ver arriba), capturado en el servidor por trigger en
  vez de con inserts del cliente. Posibles ampliaciones: UI en el móvil, recuperar notas enteras
  borradas, restaurar por id en el CLI.
- **Compartir notas:** re-envolver la clave de la nota para otro usuario + RLS (por eso
  clave-por-nota desde el inicio).
- **Acceso web:** requeriría crypto client-side en el navegador; posible pero lejos del roadmap.

## 5. Roadmap por fases

| Fase | Contenido |
|---|---|
| **4.0 Fundación** | ✅ **Desplegada y operativa** (cuenta en la app, AccountPanel, esquema `subscriptions` + RLS, proyecto Supabase real conectado, webhook `billing-webhook` de Lemon Squeezy con productos/variantes reales dados de alta) |
| **4.1 IA gestionada** | ✅ **Desplegada y operativa** (Edge Function `ai-proxy` en producción + migración 0003 + preset `noteflow` + cuotas/metering + botón de suscripción + auto-activación del preset al suscribirse + **selector excluyente de fuente del asistente** en `LlmConfigView` (NoteFlow AI vs proveedor propio/IA local) — ver § 3). Probada end-to-end. **Ampliación (0007 aplicada + redeploy hecho):** catálogo con modelos avanzados + chinos, **cuota ponderada** (`quota_tokens`, multiplicadores ×1/×2/×6 — ver § 3), endpoint `/usage` + **barra de consumo en la UI** (la sección NoteFlow AI ya la muestra vía IPC `ai:llm-usage`). **Endurecimiento (desplegado 2026-10-21: 0009 + 0010 + redeploys):** reserva + límite de concurrencia + topes de body/`max_tokens`, allowlist del body, errores del upstream mapeados, `cost_usd`; y en el webhook reembolsos, `test_mode`, validación UUID y reconciliación — ver §§ 2-3. **Cuota por coste real + catálogo renovado (0013, código listo; migración + redeploy pendientes):** presupuesto de $2/usuario/mes medido con `usage.cost`, alias `replaced_by` para modelos retirados, razonamiento inyectado por el servidor — ver § 3 |
| **4.2 Nube cifrada** | 🔨 **En curso — tramos 1, 2, 3 y 4 hechos + modo dual managed/e2ee:** fundación criptográfica (`cloudCrypto.ts` + tests) + esquema de servidor (migraciones 0004-0006) + **motor de sync** (`cloudKeys.ts`, `cloudSync.ts`/`cloudSyncLogic.ts` con tests, interfaz `SyncProvider`, IPC `cloud:*`) + **Realtime** (`cloudRealtime.ts`/`cloudRealtimeLogic.ts` con tests: push por WS + loop de seguridad 5 min) + **modos managed/e2ee** (Edge Function `cloud-keys`, default managed sin secretos, E2EE opt-in, upgrade one-way) + **Settings UI** (`CloudPanel.tsx`: onboarding con elección de modo, unlock, enable/disable/pull/lock, switch a modo privado, enforcement visual de la exclusión con GitHub Sync). **Desplegado (2026-07-12):** migraciones 0004-0006 aplicadas en el proyecto real, secret `CLOUD_MANAGED_KEK` puesto, Edge Function `cloud-keys` ACTIVE (verify JWT) y **smoke E2E del realtime verificado** (edición → evento → pull reactivo en segundos). El producto Cloud (y el Bundle) ya existen en Lemon Squeezy y sus checkout URLs (de live desde 2026-10-19) están pobladas en `cloudConfig.ts` → los planes ofrecen botón Subscribe (ver § 3, "Billing en live mode") |
| **4.3 Futuro** | Compartir notas, ¿acceso web? (el **historial de versiones** ya está hecho dentro de 4.2: migraciones 0016 + 0017 aplicadas el 2026-11-15, panel de escritorio y `noteflow history` en el CLI 2.13.0 — ver § 4) |

## 6. Fase 4.0 — implementación (parte cliente/repo)

**Sin dependencias nuevas:** nada de `@supabase/supabase-js` — GoTrue (Auth) y PostgREST son REST
puro vía `fetch` desde el proceso main.

- **`supabase/migrations/0001_foundation.sql`** — tabla `public.subscriptions` (`product`
  `'ai'|'cloud'|'bundle'`, `status` `'active'|'past_due'|'canceled'|'expired'`, `provider`,
  `provider_ref`, `renews_at`) + índice por `user_id` + RLS con **una única policy `select`**
  (`auth.uid() = user_id`). Sin policies de escritura: solo el service role (webhook del MoR,
  fase 4.1+) escribirá.
- **`supabase/README.md`** — pasos del operador: crear proyecto → correr migración → habilitar
  provider Email + SMTP propio y editar **DOS plantillas** — **"Confirm signup"** (usuarios
  nuevos) y **"Magic Link"** (existentes) — para enviar `{{ .Token }}` (por defecto mandan
  enlace, no código; con solo "Magic Link" editada, los usuarios nuevos reciben el enlace de
  confirmación en vez del código) → copiar URL + anon key a `cloudConfig.ts`.
- **`electron/cloudConfig.ts`** — `SUPABASE_URL` / `SUPABASE_ANON_KEY` (ya con los valores del
  proyecto real) + `isCloudConfigured()`. La anon key es pública por diseño (como el client ID de
  GitHub); la seguridad la da RLS.
- **`electron/account.ts`** — capa de sesión, espejo estructural de `githubSync.ts`:
  - Persistencia en `settings.json` sección `account` = `{email, userId, encryptedRefreshToken,
    entitlementsCache?}` (la cache de entitlements, ver § 2 "Resiliencia");
    el refresh token se cifra reutilizando `encryptSecret/decryptSecret` de
    `electron/ai/llm/secret.ts` (safeStorage + fallback base64). El **access token vive solo en
    memoria** con su expiry.
  - `requestOtp` (`POST /auth/v1/otp`, `create_user: true`), `verifyOtp`
    (`POST /auth/v1/verify`, `type:'email'`; guarda sesión + primer fetch de entitlements),
    `getAccessToken` (refresca si expira en <60 s vía `/auth/v1/token?grant_type=refresh_token`;
    **GoTrue rota el refresh token → se persiste siempre el nuevo**, con single-flight para evitar
    carreras; 400/401 = revocado → limpia sesión y notifica; fallo de descifrado → `sessionLocked`,
    **no** sign-out; versión discriminada `getAccessTokenResult`), `signOut` (logout best-effort con
    `?scope=local` + limpiar), `refreshEntitlements` (`GET /rest/v1/subscriptions` con RLS;
    single-flight, backoff en fallos transitorios, cachea el resultado), `getAccountStatus` (estado
    público, **nunca** tokens), `onStatusChanged`, `initAccount` (llamar tras `app.whenReady`: carga
    sesión + cache, engancha `powerMonitor` `'resume'`, y si hay sesión lanza el refresh de
    entitlements diferido 5 s, no bloquea el boot). Detalle de la resiliencia en § 2.
- **`electron/entitlements.ts`** — `computeEntitlements(rows)` pura: producto activo si hay fila
  con ese product (o `bundle`) y `status === 'active'`. Vive en `electron/` (no `src/lib/`) porque
  `tsconfig.electron.json` (`rootDir: 'electron'`) no puede importar de `src/` y el renderer solo
  ve los booleanos derivados. Testeada en `tests/electron/entitlements.test.ts`.
- **IPC** — handlers `account:get-status` / `account:request-otp` / `account:verify-otp` /
  `account:sign-out` / `account:refresh-entitlements` (+ `account:open-checkout`,
  `account:open-billing-portal` y `account:upgrade-to-bundle`, ver § 2, y `account:delete`, ver
  "Borrado de cuenta"); evento `account:status-changed` (broadcast
  del status público a todas las ventanas, patrón `sync:status-changed`). Bridge en `preload.ts`
  (`getAccountStatus`, `accountRequestOtp`, `accountVerifyOtp`, `accountSignOut`, `accountDelete`,
  `accountRefreshEntitlements`, `onAccountStatusChanged`) y tipos `AccountStatus` /
  `AccountEntitlements` / `DeleteAccountResult` en `src/types/index.ts`.
- **Errores tipados (`AccountErrorCode`)** — `AccountOpResult` lleva, además del `error` en inglés
  (fallback para logs), un **`errorCode`** de una unión cerrada (`notConfigured`, `invalidEmail`,
  `emptyCode`, `invalidCode`, `rateLimited`, `network`, `unexpectedResponse`, `sendFailed`,
  `verifyFailed`, `notSignedIn`, `refreshFailed`, `sessionLocked`, `checkoutUnavailable`,
  `checkoutInvalidUrl`, `billingPortalUnavailable`, `planChangeUnavailable`, `planChangeNotEligible`,
  `planChangeSubscriptionInactive`, y los del borrado de cuenta `sessionExpired`,
  `deleteBillingFailed`, `deleteFailed`) para
  que el renderer pinte el mensaje **en el idioma de la app** en vez del string crudo de GoTrue.
  La unión está **triplicada** (main `electron/account.ts` → renderer `src/types/index.ts` → una
  clave por código en `settings.account.errors` de los dicts EN/ES) y el espejo lo fija el test
  `tests/electron/accountErrorCodes.test.ts`. **No hay `expiredCode`:** GoTrue responde a un código
  equivocado y a uno caducado con el mismo payload (`error_code: otp_expired` / "Token has expired
  or is invalid"), así que `invalidCode` cubre ambos y la UI ofrece reenviar.
- **UI** — `src/components/Settings/AccountPanel.tsx` (sección "Account" en `SettingsModal`,
  textos vía i18n `t.settings.account.*` + `t.settings.plans.*`): no configurado → placeholder
  informativo; siempre la tarjeta "Your plan" y las mejoras opcionales (ver § 3 "Bloque de planes");
  signed out → al pie, email → código de acceso (`SignInInline.tsx`, compartido con el detalle de los
  planes); signed in → email + **Manage subscription** (solo con suscripción de LS, ver § 2; dentro de
  la tarjeta "Your plan") + Refresh + Sign out
  + **Delete account** (bloque separado al final, botón rojo con texto explicativo; abre
  `ConfirmModal` `danger` con `confirmOnEnter={false}` (Enter solo activa el botón enfocado —
  Cancel al abrir —, nunca confirma globalmente) — cuenta + datos de Cloud borrados, suscripción cancelada, notas del
  ordenador conservadas, irreversible —; spinner "Deleting account…" que bloquea el resto de
  botones; su error se pinta **justo debajo del botón** (`deleteError`, mensaje por código); al
  terminar, aviso verde `notice` ("account deleted" / `accountGone`) que sigue visible sobre el
  formulario de sign-in hasta que se pide un código nuevo).
  **Dos superficies de error, nunca a la vez:** la caja roja de arriba (`error`) para el paso de
  email, refresh y checkout (`handleSignOut` ignora el resultado de `accountSignOut()`: no pinta
  error, solo lo limpia); e **inline bajo el input del código** (`codeError`) para el
  paso de verificación — icono `AlertCircle`, borde rojo + `animate-shake` en el input,
  `aria-invalid` + `aria-describedby`/`role="alert"`, contenido seleccionado al fallar (retecleo
  directo) y limpieza del error al escribir. Ese paso incluye **"Resend code"**
  (`sendCode('resend')`, misma llamada `accountRequestOtp` sin volver al paso de email) con
  cooldown local de 60 s, igual al rate-limit por email de GoTrue (~60 s; con 30 s el primer
  reenvío fallaba con `rateLimited`).
