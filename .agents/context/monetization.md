# NoteFlow — Monetización (Fase 4): cuenta, IA gestionada, nube E2EE

- [Visión de producto](#visión-de-producto)
- [1. Backend: Supabase (veredicto y caveats)](#1-backend-supabase-veredicto-y-caveats)
- [5. Roadmap por fases](#5-roadmap-por-fases)
- [6. Fase 4.0 — implementación (parte cliente/repo)](#6-fase-40--implementación-parte-clienterepo)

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
   frente a los commits en bruto del repo de GitHub (ver `.agents/context/cloud/overview.md` § 4 "Historial de versiones").
   Futuro no-foco: compartir notas entre usuarios en tiempo real.

   **Ventajas de Cloud que comunican la app y la web** (mantener alineadas con
   `src/i18n/{en,es}/settings.ts` → `planBenefits.cloud`, `sync.choiceCloud.points` y
   `plans.addValue.cloud`, y con `docs/src/i18n/docs/pricing.{en,es}.ts` → `cloud.bullets` y
   `compare.rows`): sync automática entre dispositivos · cifrado a elegir (Estándar o Privado de
   extremo a extremo) · historial de versiones de cada sección, 30 días, restaurable en la app ·
   nada que configurar (sin repositorio de GitHub).

**Precios (decididos 2026-07, EUR** — publicados en la app (Ajustes → Cuenta y el detalle de cada plan, ver `.agents/context/monetization/managed-ai.md` § 3 "Bloque de planes") y en `/pricing` de la web):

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

## 5. Roadmap por fases

| Fase | Contenido |
|---|---|
| **4.0 Fundación** | ✅ **Desplegada y operativa** (cuenta en la app, AccountPanel, esquema `subscriptions` + RLS, proyecto Supabase real conectado, webhook `billing-webhook` de Lemon Squeezy con productos/variantes reales dados de alta) |
| **4.1 IA gestionada** | ✅ **Desplegada y operativa** (Edge Function `ai-proxy` en producción + migración 0003 + preset `noteflow` + cuotas/metering + botón de suscripción + auto-activación del preset al suscribirse + **selector excluyente de fuente del asistente** en `LlmConfigView` (NoteFlow AI vs proveedor propio/IA local) — ver `.agents/context/monetization/managed-ai.md` § 3). Probada end-to-end. **Ampliación (0007 aplicada + redeploy hecho):** catálogo con modelos avanzados + chinos, **cuota ponderada** (`quota_tokens`, multiplicadores ×1/×2/×6 — ver `.agents/context/monetization/managed-ai.md` § 3), endpoint `/usage` + **barra de consumo en la UI** (la sección NoteFlow AI ya la muestra vía IPC `ai:llm-usage`). **Endurecimiento (desplegado 2026-10-21: 0009 + 0010 + redeploys):** reserva + límite de concurrencia + topes de body/`max_tokens`, allowlist del body, errores del upstream mapeados, `cost_usd`; y en el webhook reembolsos, `test_mode`, validación UUID y reconciliación — ver §`.agents/context/monetization/account.md` § 2-3. **Cuota por coste real + catálogo renovado (0013; desplegada el 2026-10-24 con `ai-proxy` v11):** presupuesto de $2/usuario/mes medido con `usage.cost`, alias `replaced_by` para modelos retirados, razonamiento inyectado por el servidor — ver `.agents/context/monetization/managed-ai.md` § 3 |
| **4.2 Nube cifrada** | 🔨 **En curso — tramos 1, 2, 3 y 4 hechos + modo dual managed/e2ee:** fundación criptográfica (`cloudCrypto.ts` + tests) + esquema de servidor (migraciones 0004-0006) + **motor de sync** (`cloudKeys.ts`, `cloudSync.ts`/`cloudSyncLogic.ts` con tests, interfaz `SyncProvider`, IPC `cloud:*`) + **Realtime** (`cloudRealtime.ts`/`cloudRealtimeLogic.ts` con tests: push por WS + loop de seguridad 5 min) + **modos managed/e2ee** (Edge Function `cloud-keys`, default managed sin secretos, E2EE opt-in, upgrade one-way) + **Settings UI** (`CloudPanel.tsx`: onboarding con elección de modo, unlock, enable/disable/pull/lock, switch a modo privado, enforcement visual de la exclusión con GitHub Sync). **Desplegado (2026-07-12):** migraciones 0004-0006 aplicadas en el proyecto real, secret `CLOUD_MANAGED_KEK` puesto, Edge Function `cloud-keys` ACTIVE (verify JWT) y **smoke E2E del realtime verificado** (edición → evento → pull reactivo en segundos). El producto Cloud (y el Bundle) ya existen en Lemon Squeezy y sus checkout URLs (de live desde 2026-10-19) están pobladas en `cloudConfig.ts` → los planes ofrecen botón Subscribe (ver `.agents/context/monetization/managed-ai.md` § 3, "Billing en live mode") |
| **4.3 Futuro** | Compartir notas, ¿acceso web? (el **historial de versiones** ya está hecho dentro de 4.2: migraciones 0016 + 0017 aplicadas el 2026-11-15, panel de escritorio y `noteflow history` en el CLI 2.13.0 — ver `.agents/context/cloud/overview.md` § 4) |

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
    entitlementsCache?}` (la cache de entitlements, ver `.agents/context/monetization/account.md` § 2 "Resiliencia");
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
    entitlements diferido 5 s, no bloquea el boot). Detalle de la resiliencia en `.agents/context/monetization/account.md` § 2.
- **`electron/entitlements.ts`** — `computeEntitlements(rows)` pura: producto activo si hay fila
  con ese product (o `bundle`) y `status === 'active'`. Vive en `electron/` (no `src/lib/`) porque
  `tsconfig.electron.json` (`rootDir: 'electron'`) no puede importar de `src/` y el renderer solo
  ve los booleanos derivados. Testeada en `tests/electron/entitlements.test.ts`.
- **IPC** — handlers `account:get-status` / `account:request-otp` / `account:verify-otp` /
  `account:sign-out` / `account:refresh-entitlements` (+ `account:open-checkout`,
  `account:open-billing-portal` y `account:upgrade-to-bundle`, ver `.agents/context/monetization/account.md` § 2, y `account:delete`, ver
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
  informativo; siempre la tarjeta "Your plan" y las mejoras opcionales (ver `.agents/context/monetization/managed-ai.md` § 3 "Bloque de planes");
  signed out → al pie, email → código de acceso (`SignInInline.tsx`, compartido con el detalle de los
  planes); signed in → email + **Manage subscription** (solo con suscripción de LS, ver `.agents/context/monetization/account.md` § 2; dentro de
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
