# Cuenta NoteFlow, entitlements y pagos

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
    `planRemoteDelete` en `cloudSyncLogic.ts` (ver `.agents/context/cloud/overview.md` § 4 "Deletes = tombstones"). Para las ofertas, en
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
    capturada) hasta ver ambas; la auto-activación de la superficie nueva (`.agents/context/monetization/managed-ai.md` § 3 "Auto-activación…",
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
    **también** el AI/Cloud que ya tenía pagado (y la regla de pérdida apaga esa superficie, `.agents/context/monetization/managed-ai.md` § 3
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
    viva, y el handler se salta su teardown). UI en `AccountPanel` (ver `.agents/context/cloud/settings.md` § "UI" más abajo).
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
    (README `.agents/context/monetization.md` § 5, paso 6) es: listar candidatos con el mismo predicado → comprobar cada
    `provider_ref` en LS → expirar solo los confirmados (o reenviar desde el log de webhooks de LS
    el último `subscription_updated` si LS la da por activa). Recuperación de un error: reenviar
    ese evento o `set status='active', renews_at='<real>'`. Agendarla con `pg_cron` es **opcional
    y solo aceptando** ese riesgo; la migración no la programa.
