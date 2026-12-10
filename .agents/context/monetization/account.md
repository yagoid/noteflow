# Cuenta NoteFlow, entitlements y pagos

- [Auth y sesión](#auth-y-sesión)
- [Resiliencia de sesión y entitlements](#resiliencia-de-sesión-y-entitlements)
- [Errores tipados de la cuenta](#errores-tipados-de-la-cuenta)
- [Panel de la cuenta](#panel-de-la-cuenta)
- [Entitlements y tabla subscriptions](#entitlements-y-tabla-subscriptions)
- [Merchant of Record: Lemon Squeezy](#merchant-of-record-lemon-squeezy)
- [Gestionar la suscripción: portal de cliente](#gestionar-la-suscripción-portal-de-cliente)
- [Pasar al Bundle: cambio de plan](#pasar-al-bundle-cambio-de-plan)
- [Borrado de cuenta](#borrado-de-cuenta)
- [Webhook de billing](#webhook-de-billing)
- [Billing en live mode](#billing-en-live-mode)

## Auth y sesión

- **Email + OTP** de Supabase Auth, sin deep links (misma UX de "código" que el Device Flow de
  GitHub). La longitud del código (8 dígitos) la fija GoTrue; la UI no la asume y el CLI acepta
  6–10 dígitos.
- **Trampa de las plantillas de correo:** en Supabase hay que editar **dos** plantillas, "Confirm
  signup" (usuarios nuevos) y "Magic Link" (existentes), para que manden `{{ .Token }}`. Por
  defecto mandan un enlace; con solo "Magic Link" editada, los usuarios nuevos reciben el enlace de
  confirmación en vez del código. Pasos: `supabase/README.md` § 3.
- **La sesión vive en el proceso main** (`electron/account.ts`, mismo patrón que `githubSync`): el
  refresh token, cifrado con `safeStorage` (`encryptSecret` de `electron/ai/llm/secret.ts`), en
  `settings.json` sección `account`; el access token solo en memoria. Ningún token cruza al
  renderer: `getAccountStatus` devuelve solo estado público (`AccountStatus` en `src/types/index.ts`).
- **GoTrue rota el refresh token en cada refresh:** se persiste siempre el nuevo, con single-flight
  para que dos refrescos simultáneos no usen el mismo token viejo. Solo un 400/401 al refrescar
  (token revocado) cierra la sesión.
- **Anon key pública por diseño** (`electron/cloudConfig.ts`, como el client ID de GitHub): la
  seguridad la da RLS.
- **Arranque:** `initAccount` (tras `app.whenReady`) carga sesión y cache y difiere 5 s el fetch de
  entitlements para no bloquear el boot.
- **Logout local:** `signOut` (y `cloud logout` del CLI) llama a `POST /auth/v1/logout?scope=local`.
  Sin `scope=local` GoTrue revoca todas las sesiones del usuario (otros dispositivos y el CLI).
- **`settings.json` en 0600:** todos los writers del `settings.json` de `userData` pasan por
  `electron/settingsFile.ts` (`writeSettingsFile`): escritura atómica (tmp en `0600` + rename) que
  nunca guarda el `{}` de un fichero ilegible. Detalle en `.agents/context/architecture.md` § "Lectura y
  escritura de `settings.json`".

## Resiliencia de sesión y entitlements

Con el checkout en live, un fallo puntual no puede dejar a un usuario que paga viendo "Subscribe"
(riesgo de doble cobro) ni con la IA bloqueada. Código: `electron/account.ts` y lo puro en
`electron/entitlementsRetry.ts`.

### Desconocidas no son falsas

`AccountStatus.entitlementsKnown` es `false` hasta el primer fetch OK (o hasta restaurar la cache).
Mientras tanto `entitlements` es un placeholder y ningún consumidor actúa sobre él:

- El preset `noteflow` se deja usar (`isManagedAiUsable`: sesión y (`ai` o desconocidas)); el proxy
  es el juez y responde 403 si no hay plan.
- Ninguna superficie pinta ofertas (precio, checkout, cambio a Bundle), ni el estado "sin plan", ni
  el botón Enable de Cloud: muestran el aviso neutro "Couldn't verify your plan yet — Retry"
  (`PlanUnknownNotice`). Helpers en `src/lib/subscriptionPlans.ts`.
- `cloudSync.removeRemoteByPathKeys` con entitlements no verificadas (desconocidas **o restauradas de
  la cache**, `account.areEntitlementsFromCache()`) intenta el tombstone y nunca cae al `DELETE`
  físico (decisión pura `planRemoteDelete` en `cloudSyncLogic.ts`).
- Para las ofertas, en cambio, la cache sí cuenta como conocida (una cache `ai:false` muestra las
  ofertas: aceptado).

### Cache persistida

Cada fetch OK guarda `account.entitlementsCache` en `settings.json` (no es secreto, incluye los flags
`billing` y `bundleUpgrade`). Al cargar solo se usa si su `userId` coincide con el de la sesión
guardada; el fetch de fondo del boot la sobrescribe y se borra con la sesión.
`persistAccountSettings` reemplaza la sección entera, así que la rotación de token y la cache se
construyen siempre desde el `accountSettings` actual, nunca desde una copia vieja.

### Reintentos

Todo fallo transitorio (`network`, `refreshFailed`, `sessionLocked`) programa un reintento con
backoff y jitter (`entitlementsRetryDelayMs`, tope 10 min); `notConfigured` y `notSignedIn` no se
reintentan. También se reintenta en `powerMonitor` `'resume'` y al volver la red: el main de
Electron no tiene evento `online`, así que con un reintento pendiente se sondea `net.isOnline()`
cada 10 s. `refreshEntitlements` es single-flight por generación de sesión.

### Token con resultado discriminado

`getAccessTokenResult()` distingue `noSession` / `network` / `server` / `locked`, para que "Refresh"
sin red diga "no hay conexión" y no "Sign in first". Los helpers REST de Cloud lanzan un error
etiquetado por motivo (`electron/cloudAccessErrors.ts`): con sesión y sin red Cloud dice "Can't reach
NoteFlow Cloud…", no "Sign in…". `getAccessToken()` es el wrapper `string|null` para quien no
necesita el motivo.

### Sesión bloqueada

Si `safeStorage` no puede descifrar el refresh token (Linux antes de desbloquear el llavero, Keychain
denegado en macOS) **no** es un sign-out: el blob se queda en disco, `signedIn` sigue a `true`,
`sessionLocked` pasa a `true` y backoff/resume/Refresh reintentan el descifrado. Mientras está
bloqueada no se rota ni persiste nada. `AccountPanel` muestra un aviso recuperable (Retry / Sign out).

### Generación de sesión

`sessionGeneration` sube en `clearSession` y en cada sign-in. `refreshAccessToken`,
`refreshEntitlements`, `upgradeToBundle` y `deleteAccount` la capturan antes de la red y, si cambió,
descartan el resultado: persistir un token rotado tras un sign-out en vuelo resucitaría la sesión.

### Persistencia que no pierde tokens

Si escribir `settings.json` falla tras una rotación, los tokens nuevos se quedan en memoria
(`accountSettings` es la fuente de verdad), se reintenta la escritura (`pendingPersist`) y no se
relee el disco obsoleto mientras haya escritura pendiente. Igual con el sign-out (`pendingClear`),
para que una sesión cerrada no reaparezca tras reiniciar. `main.ts` llama a
`account.flushAccountPersistence()` en `before-quit` como último intento.

### Access token rechazado

Un 401 de PostgREST o del proxy de NoteFlow AI llama a `account.invalidateAccessToken()`: el siguiente
uso acuña uno nuevo (o, si el refresh token también está revocado, el 400/401 cierra sesión) en vez
de reutilizar uno muerto hasta su caducidad local.

## Errores tipados de la cuenta

`AccountOpResult` lleva, además del `error` en inglés (para logs), un `errorCode` de la unión cerrada
`AccountErrorCode`, para que el renderer pinte el mensaje en el idioma de la app. La unión está
triplicada (`electron/account.ts` → `src/types/index.ts` → una clave por código en
`settings.account.errors` de EN/ES) y el test `tests/electron/accountErrorCodes.test.ts` fija el
espejo: un código nuevo va a los tres sitios.

No hay `expiredCode`: GoTrue responde igual a un código equivocado y a uno caducado (`otp_expired`),
así que `invalidCode` cubre ambos y la UI ofrece reenviar.

## Panel de la cuenta

`src/components/Settings/AccountPanel.tsx` (sección "Account" de Ajustes; el inicio de sesión
email → código es `SignInInline.tsx`, compartido con el detalle de los planes). Invariantes de la UI:

- **Dos superficies de error, nunca a la vez:** la caja de arriba para email, refresh y checkout;
  inline bajo el input del código para la verificación. El resultado de `accountSignOut()` no pinta
  error.
- **"Resend code" con cooldown de 60 s**, igual al rate limit por email de GoTrue: con 30 s el primer
  reenvío fallaba con `rateLimited`.
- **Delete account** abre un `ConfirmModal` `danger` con `confirmOnEnter={false}`: Enter solo activa
  el botón enfocado (Cancel al abrir), nunca confirma una acción irreversible. Su error se pinta bajo
  el botón y el aviso de cuenta borrada sigue visible sobre el formulario de sign-in.
- Tarjeta "Your plan" y ofertas: `.agents/context/monetization/plans.md` § "Bloque de planes".

## Entitlements y tabla subscriptions

- **Agnósticas al proveedor de pago:** `public.subscriptions(user_id, product 'ai'|'cloud'|'bundle',
  status, renews_at, provider, provider_ref)`. RLS con una única policy `select` (`auth.uid() =
  user_id`) y ninguna de escritura: solo escribe el service role, es decir, el webhook del MoR (o el
  operador a mano). Cambiar de proveedor de pago no toca el cliente.
- **Activa = `status === 'active'`** (`computeEntitlements` en `electron/entitlements.ts`), sin mirar
  `renews_at`; lo mismo hacen `ai-proxy` y la RLS de `files`. Una fila `active` nunca expira sola si
  dejan de llegar sus eventos (ver § "Filas de test huérfanas").
- `electron/entitlements.ts` vive en `electron/` y no en `src/lib/` porque `tsconfig.electron.json`
  (`rootDir: 'electron'`) no puede importar de `src/`; el renderer solo ve los booleanos derivados.
- El fetch pide `select=product,status,renews_at,provider`: `provider` hace falta para
  `hasBillingSubscription` y `canUpgradeToBundle`.

## Merchant of Record: Lemon Squeezy

Pagos vía Lemon Squeezy como MoR (~5 % + 0,50 por transacción). Decisión:
`.agents/decisions/monetization-lemon-squeezy-mor.md`.

- **Checkout:** el IPC `account:open-checkout` construye en main la URL con
  `checkout[custom][user_id]=<uuid>` (la correlación del webhook) y la abre con `shell.openExternal`;
  el userId nunca cruza al renderer.
- **Precios con IVA incluido:** la store tiene activado "tax-inclusive pricing", así que el cliente
  paga exactamente la cifra publicada y el neto baja según el IVA del país. La web (`/pricing`,
  `/terms`) lo dice por la LSSI (art. 10.1.f) y la app en la nota de la caja de plan
  (`t.settings.plans.paymentNote`).
- La compra y la gestión son las mismas en la build de Microsoft Store que en la directa.

## Gestionar la suscripción: portal de cliente

Cancelar, cambiar la tarjeta y ver facturas solo se hace en el portal de Lemon Squeezy. "Manage
subscription" (Ajustes → Cuenta) aparece si `AccountStatus.hasBillingSubscription`: alguna fila
`provider='lemonsqueezy'` **en cualquier estado** (past_due necesita la tarjeta; una cancelada o
expirada conserva sus facturas). Las comps `provider='manual'` no lo ven, y es `false` mientras las
entitlements son desconocidas.

- **El enlace del portal de LS está pre-firmado y caduca a las 24 h**, así que no se guarda desde el
  webhook: `account:open-billing-portal` llama a la Edge Function `supabase/functions/billing-portal`
  (verify JWT), que lee las filas del usuario con el service role y filtro explícito `user_id`, elige
  la más relevante (`pickPortalSubscription`) y pide la URL a la API de LS con el secreto
  `LEMONSQUEEZY_API_KEY`. Errores con forma `{error:{message,code}}`.
- **Fallback ante cualquier fallo** (función sin desplegar, sin secreto, sin red, sin fila, LS
  caído): main abre el portal genérico de la store (`LEMONSQUEEZY_STORE_PORTAL_URL`, derivado de las
  URLs de checkout), donde se entra con el correo de la compra; la UI lo explica.
- **Main revalida toda URL** con la misma allowlist (https, `lemonsqueezy.com` o subdominio, sin
  credenciales ni puerto; `parseBillingPortalUrl` en `electron/billingPortal.ts`) antes de
  `shell.openExternal`.
- Despliegue: `supabase/README.md` § 5.1.

## Pasar al Bundle: cambio de plan

Con AI o Cloud ya pagado, pasar al Bundle **cambia el plan de la suscripción existente** (PATCH de
variante en LS); nunca abre un segundo checkout, que cobraría dos veces el producto ya pagado.
Decisión: `.agents/decisions/monetization-bundle-plan-change.md`.

### Cuándo se ofrece la mejora

`canUpgradeToBundle(rows)` (`electron/entitlements.ts`): exactamente una de AI/Cloud y procede de
exactamente una fila `active` `provider='lemonsqueezy'` con `product` `ai`|`cloud`. Llega al renderer
como `AccountStatus.bundleUpgradeAvailable` (`false` mientras las entitlements son desconocidas). No
se ofrece con una comp `manual` (no hay nada que cambiar en LS), con dos suscripciones sueltas AI +
Cloud ni con dos filas activas del mismo producto (ambiguo).

- **Con un plan mejorable, la mejora es la única oferta del otro producto** (`isPlanOffered`): no se
  ofrece además el otro producto suelto, que costaría más que el Bundle.
- **Si no es mejorable**, el otro producto sí se ofrece suelto con su propio checkout y la nota
  "Billed as a separate subscription": comprar un producto distinto nunca cobra dos veces el que ya
  tiene, mientras que un checkout de Bundle encima sí lo haría.
- Tests: `tests/lib/subscriptionPlans.test.ts`.

### Confirmación en la app

No hay página de checkout que muestre el cargo, así que "Switch to Bundle" abre un panel con el aviso
de prorrateo (i18n `settings.account.upgrade*`): se abona lo no usado del periodo, se cobra ya la
diferencia a la tarjeta guardada, el ciclo mensual/anual y la fecha de renovación no cambian. Solo
"Confirm upgrade" llama a `account:upgrade-to-bundle`. El cliente no conoce el periodo de la
suscripción, así que muestra el diferencial mensual y el anual.

### Función billing-change-plan

`supabase/functions/billing-change-plan` (verify JWT), `POST {"plan":"bundle"}`:

- Relee **todas** las filas del usuario con el service role (`pickUpgradeSubscription`, espejo de
  `canUpgradeToBundle`): 409 `already_entitled`, 404 `no_subscription`, 409 `multiple_subscriptions`.
- Si la variante en LS ya es de Bundle → 200 `{ok, changed:false}` sin volver a parchear (reintento,
  doble clic, webhook en vuelo).
- Si LS no la da por `active` sin cancelar → 409 `subscription_not_active`: cambiarle el plan a una
  cancelada la reanudaría en silencio; el usuario la reactiva antes desde el portal.
- Si no, `PATCH /v1/subscriptions/<id>` con la variante de Bundle **del mismo intervalo** e
  `invoice_immediately: true`: con el default de LS (sumar la diferencia a la próxima factura) cabría
  mejorar, usar el Bundle y cancelar antes de renovar sin pagar la diferencia.
- La variante destino sale del secreto `LEMONSQUEEZY_BUNDLE_UPGRADE_MAP`, validado contra
  `LEMONSQUEEZY_VARIANT_MAP` (origen ai/cloud, destino bundle; si no, 500 `not_configured`) para no
  mover nunca a un cliente a una variante que el webhook no reconozca como `bundle` (cobrado sin
  entitlement). `parseVariantMap` está duplicado del webhook porque cada función se despliega
  autocontenida; el test fija que ambos parsean igual.

### Entitlements sin duplicar ni perder

La función **no escribe** en `subscriptions`. LS manda `subscription_updated` +
`subscription_plan_changed` de la misma suscripción con la variante nueva; `billing-webhook` la mapea a
`bundle` y `apply_subscription_event` actualiza `product` en la misma fila (upsert por `(provider,
provider_ref)`). Una sola fila: ni doble entitlement ni pérdida, y el webhook sigue siendo el único
escritor.

### Cliente del cambio de plan

`account.upgradeToBundle()` traduce la respuesta con `planChangeOutcome` (`electron/planChange.ts`).
**Sin fallback** (a diferencia del portal): un fallo nunca abre un checkout. Tras el OK re-pide
entitlements con backoff corto hasta ver ambas; la transición `false→true` enciende sola la superficie
nueva (`.agents/context/monetization/plans.md` § "Auto-activación").

- **Dos suscripciones sueltas AI + Cloud** no se fusionan automáticamente (la función respondería
  `already_entitled`); si un cliente lo pide, a mano: `supabase/README.md` § 5.2.
- **Cambiar de intervalo** (mensual ↔ anual) no se ofrece en la app: portal de LS u operador.

### Riesgos abiertos del cambio de plan

- **Sin probar contra la API real de LS:** falta comprobar en test mode que el `PATCH` con solo
  `variant_id` basta para mover entre productos distintos de la store (si LS exigiera `product_id`,
  añadirlo en `buildPlanChangeBody`), el importe prorrateado real y qué pasa si el cobro inmediato
  falla. Pasos 4–5 de `supabase/README.md` § 5.2.
- **Si el cobro inmediato falla (sin mitigar):** el `PATCH` ya cambió la variante y la UI ya dijo
  "Plan changed". Si LS pone la suscripción en `past_due`, la fila queda `product='bundle'`,
  `status='past_due'` y el usuario pierde también el producto que ya tenía pagado (la regla de
  pérdida apaga esa superficie), y las ofertas vuelven a mostrar los checkouts, invitando a una
  segunda suscripción. Salida actual: "Manage subscription" para actualizar la tarjeta; al cobrar, LS
  la vuelve a `active`. Pendiente decidir si se mitiga (aviso de `past_due` en Ajustes → Cuenta y no
  ofrecer checkouts con una fila de LS `past_due`).

## Borrado de cuenta

### Función delete-account

`supabase/functions/delete-account` (verify JWT, `POST` sin body). Errores `{error:"<code>",
message}` (string, no el objeto de `billing-portal`: es el contrato del móvil). Orden, con motivo:

1. Usuario por `/auth/v1/user`.
2. Por **cada** fila `provider='lemonsqueezy'`, aunque esté `expired` (un reembolso total la expira
   sin cancelarla en LS): si LS no la da por `cancelled`/`expired`, se cancela (el periodo pagado se
   agota sin más cobros). Cualquier fallo aquí, incluido un 404 de LS (key o fila de test), es 502
   `billing_cancel_failed` **sin borrar nada**: nunca se borra a ciegas a alguien que sigue pagando.
3. `DELETE` con service role de `USER_DATA_TABLES`. El test las ata a las tablas con `on delete
   cascade` de las migraciones: una tabla nueva de datos de usuario va a esa lista. `feedback` se
   conserva anónimo (`on delete set null`).
4. `DELETE /auth/v1/admin/users/<id>`.

Idempotente: un reintento ve las suscripciones ya canceladas, los deletes son no-ops, admin 404 =
éxito y un token de un usuario que ya no existe responde 200. Los eventos de LS que llegan después
violan la FK: `billing-webhook` responde 200 `ignored` ante un `23503` en vez de dejar a LS
reintentando, y si el estado crudo de LS no es `cancelled`/`expired` (checkout pagado tras el
borrado, suscripción reanudada) loguea "CANCEL subscription … in Lemon Squeezy" para el operador.
Despliegue: `supabase/README.md` § 9; páginas públicas `/privacy#deletion` y `/delete-account`.

### Cliente de escritorio del borrado

Ajustes → Cuenta → Delete account, réplica del `deleteAccount` del móvil (repo noteflow-mobile,
src/core/accountSession.ts). `account.deleteAccount()` + `deleteAccountOutcome`
(`electron/deleteAccount.ts`):

- Un 401 invalida el access token y reintenta **una** vez; si en ese reintento el refresh token
  también es rechazado, se da por borrada (`accountGone`: lo más probable es que un intento anterior
  la borrase y se perdiese la respuesta).
- Cualquier fallo deja la sesión como estaba.
- Tras el OK: `clearSession()` como un sign-out pero **sin** `/logout` (el usuario ya no existe); el
  flanco de sign-out hace el teardown habitual. El handler `account:delete` (`main.ts`) además apaga
  Cloud otra vez como red de seguridad (sin tocar notas locales ni journal) y **borra el registro
  `accountRestore`** recién escrito: una cuenta nueva con el mismo email no debe heredar la
  reactivación de la borrada.

## Webhook de billing

`supabase/functions/billing-webhook`, desplegada con `--no-verify-jwt` (LS no manda JWT). Única vía
de escritura de `subscriptions`.

- **Firma:** HMAC-SHA256 de `X-Signature` sobre el body crudo con `LEMONSQUEEZY_WEBHOOK_SECRET`,
  comparación en tiempo constante (`crypto.subtle.verify`).
- **Variantes → producto** con el secreto `LEMONSQUEEZY_VARIANT_MAP` (`"<variante>:ai,…"`).
- **Estados:** `on_trial|active|cancelled → active` (una cancelada sigue pagada hasta `ends_at`);
  `past_due|unpaid|paused → past_due`; `expired → expired`.
- **`apply_subscription_event`** (RPC, redefinida en la 0010): un único `INSERT … ON CONFLICT
  (provider, provider_ref) DO UPDATE … WHERE excluded.updated_at >= updated_at`, así que un evento
  viejo no pisa uno nuevo aunque lleguen a la vez. El `user_id` no cambia en conflicto; sin
  `user_id` en `custom_data` solo actualiza, nunca inserta.
- **Eventos no procesables** (variante desconocida, otro `data.type`, payload malformado) → 200
  `{ignored}`, para no entrar en el bucle de reintentos de LS.
- **`test_mode`:** los eventos con `meta.test_mode === true` se ignoran salvo
  `LEMONSQUEEZY_ALLOW_TEST_MODE=true`, que nunca se pone en producción.
- **`custom_data.user_id` se valida como UUID:** la URL del checkout es pública; un valor basura se
  trata como ausente (solo-update + aviso) en vez de un 500 por el cast que dejaría a LS reintentando.
- Eventos suscritos en el webhook de LS: los 7 `subscription_*` de estado más
  `subscription_payment_refunded` y `subscription_plan_changed`.

### Reembolsos

Solo un reembolso **total** (`subscription_payment_refunded` con la factura en `status='refunded'`)
expira la suscripción, vía `expire_subscription_ref`, que pone `status='expired'` y
`updated_at='infinity'`: LS no cancela la suscripción al reembolsar y siguen llegando eventos más
nuevos que, con `now()`, la reactivarían por el guard de orden. Nada más lee
`subscriptions.updated_at`. Un reembolso parcial solo se loguea (decide el operador).

- **Tras todo reembolso total hay que cancelar la suscripción en LS a mano:** con la fila bloqueada en
  `infinity` nuestro lado ya no reacciona y el cliente seguiría pagando sin acceso (contracargos). El
  log del webhook lo recuerda.
- **El webhook no distingue qué factura se reembolsa:** el reembolso total de una factura antigua
  expira también el periodo actual ya pagado. Runbook en `supabase/README.md` § 5.

### Reconciliación manual

`expire_stale_subscriptions()` (0010) expira las filas `lemonsqueezy` `active` con `renews_at` de hace
más de 7 días (red ante un `subscription_expired` perdido). Tiene falsos positivos: `renews_at` solo
avanza con el `subscription_updated` de cada renovación, y si esa entrega se pierde un cliente que sí
paga se expiraría. Por eso es revisión manual, no automática: listar candidatos, comprobar cada
`provider_ref` en LS y expirar solo los confirmados (`supabase/README.md` § 5, paso 6). Agendarla con
`pg_cron` solo aceptando ese riesgo; la migración no la programa.

## Billing en live mode

Los productos se copiaron de test a live con "Copy to Live Mode", y **los IDs de variante cambian
entre modos**:

| Producto | Live mensual / anual | Test mensual / anual |
|---|---|---|
| `ai` (LS: "NoteFlow IA") | 2268405 / 2268404 | 1892927 / 1892907 |
| `cloud` | 2268416 / 2268417 | 1901112 / 1901138 |
| `bundle` | 2268409 / 2268410 | 1901146 / 1901150 |

Cada producto tiene además una variante `Default` en `pending` que no se vende y no va en el map.

- **`LEMONSQUEEZY_VARIANT_MAP` lleva solo los IDs de live.** Test y live comparten signing secret, así
  que el map (más el filtro de `test_mode`) es lo que separa ambos modos: con los de test, cualquiera
  completaría el checkout de test con la tarjeta de prueba de LS y obtendría una entitlement real
  gratis (las URLs de test están en el historial público de `electron/cloudConfig.ts`).
- **Volver a probar en test** reabre ese agujero: mantener la ventana corta y, al retirar los IDs,
  expirar o borrar las filas creadas durante ella.
- Repetir el proceso en otro proyecto: `supabase/README.md` §§ 5-6.

### Filas de test huérfanas

Como el acceso no mira `renews_at` y los eventos de test ya se ignoran, una fila de test `active`
nunca expira sola. El webhook no guarda `test_mode`: se reconocen por `provider_ref` o por ser
anteriores al paso a live (2026-10-19).

### Cuenta del operador y accesos regalados

Para regalar acceso se inserta a mano una fila `provider='manual'` por usuario. El webhook y la
reconciliación nunca tocan filas `manual`, y el acceso depende solo de esa fila: no hay lista de
emails ni excepción en el código. La del operador (`provider_ref='operator-comp'`, `bundle`) está en
`expired` porque paga como un usuario normal; reactivarla es un `update … set status='active'` sobre
esa fila.
