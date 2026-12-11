# Supabase — backend de NoteFlow (fases 4.x: cuenta, IA gestionada, nube E2EE)

Instrucciones para el **operador** (el dueño del proyecto Supabase). El código cliente ya está
implementado (`electron/account.ts` + panel Account en Settings) y queda **inerte** hasta que
`electron/cloudConfig.ts` tenga la URL y la anon key reales.

## 1. Crear el proyecto

1. Entrar en [supabase.com](https://supabase.com) y crear un proyecto nuevo (plan Free vale para
   empezar; región europea recomendada).
2. Guardar la **database password** en un sitio seguro (no la necesita la app, solo el operador).

## 2. Correr la migración

Opción A — **SQL Editor** (dashboard):

1. Dashboard → SQL Editor → New query.
2. Pegar el contenido de `supabase/migrations/0001_foundation.sql` y ejecutar.

Opción B — **Supabase CLI**:

```bash
supabase link --project-ref <project-ref>
supabase db push   # aplica supabase/migrations/*.sql
```

## 3. Configurar Auth (email + OTP de 8 dígitos)

1. Dashboard → **Authentication → Sign In / Providers**: habilitar el provider **Email**.
   - "Confirm email" puede quedar en el default; el flujo OTP verifica el email por sí mismo.
2. **SMTP propio — OBLIGATORIO, no solo para producción.** Con el SMTP integrado de Supabase
   **no se pueden editar las plantillas de email** (ni asunto ni cuerpo) y la plantilla por
   defecto de "Magic Link" solo manda el enlace (`{{ .ConfirmationURL }}`), nunca el código
   numérico. Como el login de NoteFlow es **sin deep links** (el usuario teclea el código, no
   abre un enlace), sin SMTP propio el flujo de login **no funciona ni en desarrollo**.

   El proveedor es **[Resend](https://resend.com)**.

   **Verificar un dominio propio — imprescindible para tener usuarios reales.** Sin dominio
   verificado, Resend presta su `resend.dev` en modo **sandbox**: solo deja enviar a la dirección
   del titular de la cuenta. Sirve para probar el login con tu propio email, pero **cualquier otro
   destinatario recibe un rechazo**, así que el registro de usuarios no funciona hasta verificar.

   1. Resend → **Domains → Add Domain**. Usar un **subdominio** de envío
      (hoy `noteflow.yagoid.es`), no el dominio raíz: aísla la reputación de envío y deja el raíz
      libre para correo personal. La **región no se puede cambiar** después sin rehacer el
      dominio — `eu-west-1` (Ireland) para usuarios europeos.
   2. Crear en el DNS los registros que muestra Resend: un **MX** para los bounces, un **TXT** con
      el SPF y un **TXT** con la clave DKIM (más un `_dmarc` opcional). Si el proveedor de DNS
      soporta la **autorización automática** que ofrece Resend (Cloudflare entre otros), es la vía
      recomendada: evita los dos fallos típicos de hacerlo a mano — repetir el dominio en el campo
      "Name" (`send.sub.dominio.es.dominio.es`) y dejar un CNAME proxied (en Cloudflare, nube
      naranja) que hace que la verificación no pase nunca.
   3. Verificar en Resend (con Cloudflare suele tardar minutos, no horas).
   4. Resend → **API Keys** → crear una con permiso **Sending access** y restringida al dominio,
      en vez de una de acceso total.
   5. Dashboard de Supabase → Authentication → sección **SMTP Settings** ("Set up custom SMTP"):
      - Host: `smtp.resend.com`
      - Port: `465` (SSL) o `587` (TLS)
      - Username: `resend`
      - Password: la API key de Resend
      - Sender email: una dirección del dominio verificado (hoy `noreply@noteflow.yagoid.es`)
      - Sender name: `NoteFlow`
   6. Guardar y **probar con un email que no sea el del titular de la cuenta de Resend**: es el
      único test que demuestra que el sandbox ya no aplica.

   > **Cuota:** el tier gratuito de Resend son **100 correos/día y 3.000/mes**, y **cada intento
   > de login gasta uno**. Al agotarse, los OTP dejan de salir y el login se cae sin más señal que
   > un `sendFailed` — vigilar el consumo según crezca la base de usuarios.

3. Dashboard → **Authentication → Emails** → editar **DOS plantillas**: **"Confirm signup"** y
   **"Magic Link"**. Con "Confirm email" activado (el default), el primer OTP de una cuenta
   **nueva** sale por la plantilla "Confirm signup" — no por "Magic Link", que solo se usa para
   usuarios ya confirmados. Si solo se edita "Magic Link", los usuarios nuevos reciben el correo
   de confirmación con enlace en vez del código. Ahora que hay SMTP propio, el editor se
   desbloquea; poner en **ambas** el mismo cuerpo:

   ```html
   <h2>Your NoteFlow sign-in code</h2>
   <p>Enter this code in NoteFlow to sign in:</p>
   <h1>{{ .Token }}</h1>
   <p>This code expires in 1 hour. If you didn't request it, you can ignore this email.</p>
   ```

   La clave es usar `{{ .Token }}` (el código numérico — 8 dígitos en este proyecto; la longitud es configurable en GoTrue
   y ni la app ni el CLI la fijan) en lugar de `{{ .ConfirmationURL }}`.
   La app llama a `POST /auth/v1/otp` con `create_user: true` y verifica con `type: 'email'`
   (acepta tanto el token de signup como el de login), así que el registro y el login comparten
   flujo y ambas plantillas deben mandar el código.

## 4. Conectar la app

1. Dashboard → **Settings → Data API**: copiar la **Project URL** y la **anon (public) key**.
2. Pegarlas en `electron/cloudConfig.ts` (`SUPABASE_URL` sin slash final, `SUPABASE_ANON_KEY`).
3. `npm run build` y listo: el panel Settings → Account pasa de "not available in this build"
   al flujo real de sign-in.

> **Nota de seguridad:** la anon key es **pública por diseño** (mismo modelo que el client ID de
> GitHub que ya va embebido para el Device Flow del sync). No da acceso a nada por sí sola: la
> seguridad la dan las **RLS policies** (cada usuario solo lee sus filas) y los JWT de Auth.
> Lo que NUNCA debe salir del dashboard es la **service role key**.

## 5. Lemon Squeezy (pagos)

Lemon Squeezy es el **Merchant of Record**: cobra, gestiona el IVA por país y notifica los cambios
de suscripción por webhook. La Edge Function `supabase/functions/billing-webhook` recibe esos
webhooks, verifica la firma HMAC y escribe en `public.subscriptions` vía la RPC
`apply_subscription_event` (migración 0002). Pasos del operador:

1. **Crear la store y los productos** en [lemonsqueezy.com](https://www.lemonsqueezy.com):
   un producto por plan (AI / Cloud / Bundle, según lo que se lance) con **variantes mensual y
   anual**. Anotar el **variant ID** de cada variante (visible en la URL o en la API de cada
   variante): harán falta para el variant map.

2. **Correr las migraciones 0002 y 0010** (`supabase/migrations/0002_billing.sql` y
   `0010_billing_hardening.sql`), igual que la 0001 (SQL Editor o `supabase db push`). La 0002 crea
   el índice único `(provider, provider_ref)` y la función `apply_subscription_event`. La 0010 la
   redefine (misma firma: un único `INSERT … ON CONFLICT DO UPDATE` con guard de orden, que cierra
   la carrera en la que un evento más nuevo de una suscripción recién creada se perdía) y añade
   `expire_subscription_ref` (reembolsos, ver abajo) y `expire_stale_subscriptions`
   (reconciliación, paso 6). Todas solo invocables por el service role.
   ⚠️ **Orden:** `supabase db push` **antes** de `supabase functions deploy billing-webhook
   --no-verify-jwt` — la función nueva llama a `expire_subscription_ref` ante un reembolso; sin la
   0010 ese evento respondería 500 y LS lo reintentaría hasta aplicarla.

3. **Configurar los secretos** de la Edge Function:

   ```bash
   supabase secrets set LEMONSQUEEZY_WEBHOOK_SECRET=<signing-secret> \
     LEMONSQUEEZY_VARIANT_MAP=890123:ai,890124:cloud,890125:bundle
   ```

   El variant map mapea cada variant ID de LS a nuestro `product` (`ai` | `cloud` | `bundle`);
   deben entrar **todas** las variantes (mensual y anual). Un evento con una variante que no esté
   en el mapa se ignora (respuesta 200 + `console.warn` en los logs de la función).

   > **En producción, solo variantes de live mode.** Los webhooks de test y de live comparten
   > signing secret, así que el map es lo único que separa ambos modos: con IDs de test dentro,
   > cualquiera podría pagar el checkout de test con la tarjeta de prueba de LS y obtener una
   > entitlement real. Al pasar a live, quita los IDs de test y expira o borra las filas de test
   > que sigan `active` en `public.subscriptions`, porque sus eventos ya no se procesarán y no
   > expirarían nunca.
   >
   > Segundo filtro (desde la 0010 / redeploy del webhook): la función **ignora todo evento con
   > `meta.test_mode: true`** (200 `{ignored: "test mode event"}`). El secreto opcional
   > `LEMONSQUEEZY_ALLOW_TEST_MODE=true` lo desactiva — **solo** para un proyecto Supabase de
   > pruebas; **nunca** en producción.

   `custom_data.user_id` se valida como UUID: un valor que no lo sea (la URL del checkout es
   pública, cualquiera puede poner cualquier cosa) se trata como ausente (camino de solo-update) y
   se loguea un `console.warn`, en vez de reventar el cast a `uuid` de la RPC con un 500 que dejaría
   a LS en bucle de reintentos.

4. **Desplegar la función** — el flag es imprescindible, porque el webhook de LS llega **sin JWT
   de Supabase** (su autenticación es la firma HMAC):

   ```bash
   supabase functions deploy billing-webhook --no-verify-jwt
   ```

5. **Dar de alta el webhook en LS**: dashboard → **Settings → Webhooks** → Add endpoint:
   - URL: `https://<project-ref>.supabase.co/functions/v1/billing-webhook`
   - Signing secret: el mismo valor que `LEMONSQUEEZY_WEBHOOK_SECRET`
   - Eventos: suscribir los `subscription_*` (`subscription_created`, `subscription_updated`,
     `subscription_cancelled`, `subscription_resumed`, `subscription_expired`,
     `subscription_paused`, `subscription_unpaused`, **`subscription_plan_changed`**) y
     **`subscription_payment_refunded`** (reembolsos, ver abajo). El resto de
     `subscription_payment_*` y los `order_*` pueden suscribirse o no: la función los ignora
     (responde 200).
   - ⚠️ **Pendiente del operador (2026-10):** el webhook de live se dio de alta con los 7 eventos
     originales; añadir a mano en el dashboard de LS (Settings → Webhooks → editar)
     `subscription_payment_refunded` y `subscription_plan_changed`.

6. **Reconciliación (red de seguridad) — revisión MANUAL, no automática.** Si se pierde un
   `subscription_expired` (webhook caído, reintentos agotados), la fila se quedaría `active` para
   siempre — el acceso se concede por `status`, sin mirar `renews_at`. Para detectarlo, la 0010
   trae `expire_stale_subscriptions()`: expira las filas de Lemon Squeezy `active` cuyo
   `renews_at` (que en las canceladas es el `ends_at`) pasó hace más de **7 días**, y devuelve
   cuántas tocó. **Nunca** toca `provider='manual'` (la fila comp del operador) ni filas con
   `renews_at` null, y no cambia `updated_at`.

   ⚠️ **Falsos positivos — por qué NO se agenda a ciegas:** `renews_at` solo avanza cuando llega el
   `subscription_updated` de cada renovación. Si se pierde **esa** entrega (LS reintenta poco
   tiempo), un cliente que **sí está pagando** conserva el `renews_at` viejo y la función lo
   expiraría 7 días después. No se arregla solo: el siguiente evento de LS de esa suscripción
   puede tardar **un mes** (plan mensual — un año en el anual) salvo que se reenvíe a mano. O sea
   que el predicado da **candidatos**, no certezas. Flujo recomendado (p. ej. una vez por semana):

   1. **Listar candidatos** (SQL Editor):

      ```sql
      select user_id, product, provider_ref, renews_at
        from public.subscriptions
       where provider = 'lemonsqueezy' and status = 'active'
         and renews_at < now() - interval '7 days';
      ```

   2. **Comprobar cada `provider_ref` en Lemon Squeezy** (dashboard → Subscriptions, o
      `GET /v1/subscriptions/<id>` de su API). Si LS la da por `expired`/impagada → candidato
      confirmado. Si LS la da por `active` → se perdió un evento: **no expirar**; reenviar el último
      `subscription_updated` desde el log del webhook (dashboard de LS → Settings → Webhooks →
      entregas → *Resend*) para que la fila se ponga al día.
   3. **Expirar solo los confirmados**, uno a uno:

      ```sql
      update public.subscriptions
         set status = 'expired'
       where provider = 'lemonsqueezy' and provider_ref = '<id confirmado>';
      ```

      o `select public.expire_stale_subscriptions();` **solo si todos** los candidatos del paso 1
      están confirmados.

   **Si se expiró a alguien por error:** reenviar desde el log de webhooks de LS el último
   `subscription_updated` de esa suscripción (su `updated_at` es ≥ el de la fila, que la función no
   tocó, así que el guard de orden lo deja pasar y restaura `status`/`renews_at`), o a mano:
   `update public.subscriptions set status = 'active', renews_at = '<renews_at real según LS>'
   where provider = 'lemonsqueezy' and provider_ref = '<id>';`.

   **pg_cron (opcional, solo aceptando el riesgo de falsos positivos de arriba):** si el operador
   prefiere expirar automáticamente y asumir que, de vez en cuando, un cliente que paga pierda el
   acceso hasta que alguien lo note y lo restaure, habilitar `pg_cron` (Dashboard → Database →
   Extensions) y:

   ```sql
   -- ⚠️ Expira sin revisión: puede cortar a clientes al corriente de pago (ver arriba).
   select cron.schedule('expire-stale-subscriptions', '0 4 * * *',
     $$select public.expire_stale_subscriptions()$$);
   ```

   (Comprobar con `select * from cron.job;` y el historial en `cron.job_run_details`; quitarlo con
   `select cron.unschedule('expire-stale-subscriptions');`.)

> **Reembolsos.** Lemon Squeezy **no cancela** la suscripción al reembolsar: sin hacer nada, el
> comprador reembolsado conservaría el acceso **y LS le seguiría cobrando** cada renovación. Con
> `subscription_payment_refunded` suscrito, un **reembolso total** (factura en estado `refunded`)
> llama a `expire_subscription_ref`, que pone `status='expired'` y `updated_at='infinity'`, y la
> función loguea `billing-webhook: subscription <id> expired after a full refund — CANCEL
> subscription <id> in Lemon Squeezy`. Un **reembolso parcial** (`partial_refund`) se ignora y se
> loguea (`billing-webhook: ignoring refund event (…)`): decide el operador. Un reembolso que llega
> antes de que exista la fila es un no-op (se loguea).
>
> ⚠️ **Paso OBLIGATORIO tras todo reembolso total (automático o manual): cancelar la suscripción en
> Lemon Squeezy** (dashboard → Subscriptions → la suscripción → *Cancel subscription*, o
> `DELETE /v1/subscriptions/<id>` de su API). Con la fila bloqueada en `updated_at='infinity'`
> nuestro lado ya no reacciona a nada que mande LS, así que si no se cancela allí el cliente sigue
> pagando **sin acceso** → contracargos y riesgo de consumo. Lo más limpio es cancelar en el mismo
> momento en que se emite el reembolso.
>
> ⚠️ **Reembolsar una factura ANTIGUA también expira:** el webhook no distingue qué factura se
> reembolsa; un reembolso total de cualquier factura de la suscripción la expira, aunque el periodo
> **actual** esté pagado. Reembolsar a sabiendas (si solo se quiere devolver un mes viejo y mantener
> el acceso, usar un reembolso parcial, o restaurar la fila a mano como se indica abajo).
>
> **Runbook manual** (p. ej. reembolso hecho antes de suscribir el evento, o uno parcial que se
> quiere tratar como total): 1) **cancelar la suscripción en LS** (obligatorio, ver arriba);
> 2) en el SQL Editor:
>
> ```sql
> update public.subscriptions
>    set status = 'expired', updated_at = 'infinity'
>  where provider = 'lemonsqueezy' and provider_ref = '<id de suscripción de LS>';
> ```
>
> **Por qué `'infinity'` y no `now()`:** LS sigue mandando eventos de la suscripción con un
> `updated_at` posterior al reembolso — `subscription_updated` mientras no se cancele y, al
> cancelarla, `subscription_cancelled` (que mapeamos a `active` hasta `ends_at`) — y el guard
> `p_event_at >= updated_at` de `apply_subscription_event` la volvería a poner `active`. Con `'infinity'` ningún evento de LS puede ganarle. Nada más lee
> `subscriptions.updated_at` (el cliente pide solo `product,status,renews_at,provider`). Para **deshacerlo**
> (reembolso por error, sin haber cancelado en LS): `set status = 'active', updated_at = now()` y
> el siguiente evento de LS la deja como corresponda.

> **Correlación compra ↔ usuario:** la app abre el checkout con
> `checkout[custom][user_id]=<uuid del usuario de Supabase>` (handler `account:open-checkout`,
> implementado en la fase 4.1). Las compras SIN ese dato no se pueden atribuir a ninguna cuenta:
> el webhook las loguea (`console.warn`) y **no inserta** fila nueva (solo actualizaría una
> suscripción ya existente).

### 5.1 Portal de cliente ("Manage subscription")

Cancelar, cambiar de plan, actualizar la tarjeta y descargar facturas se hace en el **customer
portal** de Lemon Squeezy. La app lo abre desde Settings → Subscription → **Manage subscription**
(solo para cuentas con alguna fila `provider='lemonsqueezy'`; las comps `manual` no lo ven). El
enlace por suscripción que da LS (`data.attributes.urls.customer_portal`) está **pre-firmado y
caduca a las 24 h**, así que no se guarda desde el webhook: la Edge Function
`supabase/functions/billing-portal` lo pide a la API de LS en cada clic (resuelve al usuario por
su JWT, elige su fila de LS más relevante con el service role y llama a
`GET https://api.lemonsqueezy.com/v1/subscriptions/<provider_ref>`). Pasos del operador:

1. **Crear una API key de LS** (dashboard → Settings → **API** → *New API key*), en **live mode**
   (una key de test solo ve suscripciones de test). Da acceso completo a la store: es un secreto
   de servidor, nunca va en el cliente.
2. **Ponerla como secreto** y **desplegar la función con verificación de JWT** (el default, sin
   `--no-verify-jwt`: la llama la app con el access token del usuario):

   ```bash
   supabase secrets set LEMONSQUEEZY_API_KEY=<api-key-de-live>
   supabase functions deploy billing-portal
   ```

3. **Comprobar** (con el access token de una cuenta que tenga suscripción de LS; sin token → 401
   `missing_token`; sin suscripción → 404 `no_subscription`):

   ```bash
   curl -sX POST https://<project-ref>.supabase.co/functions/v1/billing-portal \
     -H "Authorization: Bearer <access-token>" -H "apikey: <anon-key>"
   # → {"url":"https://<store>.lemonsqueezy.com/billing?expires=…&signature=…"}
   ```

**Fallback (no requiere nada):** si la función no está desplegada, falta el secreto, LS falla o
no hay fila, la app abre el portal genérico de la store (`https://<store>.lemonsqueezy.com/billing`,
derivado de las URLs de checkout de `electron/cloudConfig.ts`), donde el cliente entra con el
correo de la compra. Así el botón funciona desde el primer día; la función solo ahorra ese login.

### 5.2 Pasar al Bundle (cambio de plan, "Upgrade")

Con **una** de AI / Cloud pagada en Lemon Squeezy, la app ofrece el Bundle como **cambio de plan de
esa misma suscripción** (no una segunda): la Edge Function `supabase/functions/billing-change-plan`
comprueba la suscripción en LS y hace `PATCH https://api.lemonsqueezy.com/v1/subscriptions/<id>`
con la variante de Bundle **del mismo intervalo** e `invoice_immediately: true` (prorrateo: se abona
lo no usado y se cobra ya la diferencia; desde la renovación, precio del Bundle; misma fecha de
renovación). Las entitlements las actualiza el webhook de siempre: LS manda `subscription_updated` /
`subscription_plan_changed` de la misma suscripción con el `variant_id` nuevo y `billing-webhook`
pone esa misma fila en `product='bundle'`. Diseño completo en
`.agents/context/monetization/account.md` § "Pasar al Bundle: cambio de plan". Pasos del operador:

1. **Requisitos ya existentes:** `LEMONSQUEEZY_API_KEY` (de live, § 5.1) y `LEMONSQUEEZY_VARIANT_MAP`
   (§ 5, paso 3) — los secretos son de proyecto, la función nueva los lee igual. El webhook de live
   debe escuchar `subscription_updated` (y `subscription_plan_changed`).
2. **Secreto nuevo** — de cada variante de AI y Cloud a la variante de Bundle **del mismo
   intervalo** (IDs de live en `.agents/context/monetization/account.md` § "Billing en live mode"):

   ```bash
   supabase secrets set LEMONSQUEEZY_BUNDLE_UPGRADE_MAP=2268405:2268409,2268404:2268410,2268416:2268409,2268417:2268410
   ```

   (AI mensual→Bundle mensual, AI anual→Bundle anual, Cloud mensual→Bundle mensual, Cloud
   anual→Bundle anual.) La función lo valida contra `LEMONSQUEEZY_VARIANT_MAP` (origen `ai`/`cloud`,
   destino `bundle`); si no cuadra responde 500 `not_configured` y loguea el motivo.
3. **Desplegar con verificación de JWT** (el default, como `billing-portal`):

   ```bash
   supabase functions deploy billing-change-plan
   ```

   ⚠️ **Antes de publicar la versión de la app** que muestra "Upgrade": sin la función, el botón
   responde "Couldn't change your plan right now" (no hay fallback a checkout, a propósito).
4. **Probar en test mode** (proyecto Supabase de pruebas o ventana corta, ver § 5 sobre los riesgos
   de meter IDs de test): suscripción de AI de test → "Upgrade" → comprobar en LS la factura
   prorrateada, que la suscripción pasa a la variante de Bundle **sin** crear otra, y que la fila de
   `public.subscriptions` cambia a `product='bundle'` (misma `provider_ref`). Verificar también que
   el `PATCH` solo con `variant_id` basta para cambiar de producto (si LS pidiera `product_id`,
   añadirlo en `buildPlanChangeBody`).
5. **Comprobar** (cuenta con una sola suscripción de LS activa):

   ```bash
   curl -sX POST https://<project-ref>.supabase.co/functions/v1/billing-change-plan \
     -H "Authorization: Bearer <access-token>" -H "apikey: <anon-key>" \
     -H "Content-Type: application/json" -d '{"plan":"bundle"}'
   # → {"ok":true,"product":"bundle","changed":true}   (repetido: "changed":false, sin nuevo cargo)
   ```

   Errores: 404 `no_subscription` (sin suscripción de LS o solo una comp), 409 `already_entitled` /
   `multiple_subscriptions` / `subscription_not_active` (cancelada, impagada, pausada o en trial: el
   cliente la reactiva antes en el portal), 502 si LS falla.

**Dos suscripciones sueltas AI + Cloud** (paga €9,98/mes en vez de €7,99): la app no ofrece nada
(ya tiene ambas) y la función responde `already_entitled`. Si el cliente pide unificarlas, a mano en
LS: cambiar **una** a la variante de Bundle de su intervalo (dashboard → la suscripción → *Change
plan*, o el mismo `PATCH`; prorrateado) y **cancelar la otra** (sigue activa hasta su `ends_at`; LS
no reembolsa solo el resto — decidir un reembolso parcial si procede: un reembolso **total** la
expiraría por el webhook, ver "Reembolsos" en § 5). La fila cancelada queda `active` hasta `ends_at`
y luego `expired`; el Bundle cubre ambas entitlements entretanto, sin duplicar acceso.

## 6. NoteFlow AI (proxy LLM)

La Edge Function `supabase/functions/ai-proxy` expone un endpoint OpenAI-compatible
(`POST .../ai-proxy/chat/completions` + `GET .../ai-proxy/models`; además `GET .../ai-proxy/usage` y,
desde la migración 0018, `POST .../ai-proxy/autocomplete` — ver "Autocompletado en el editor" más
abajo) que valida la sesión de Supabase
del usuario, comprueba el entitlement `ai`/`bundle` y la cuota mensual, y reenvía a **OpenRouter**
con la única key del servidor. El consumo se registra en `usage_events` (migración 0003) leyendo el
bloque `usage` que OpenRouter añade al final del stream. Desde la **migración 0013** la cuota es un
**presupuesto de coste real en USD** por usuario y mes (`AI_MONTHLY_BUDGET_USD`, default $2): cada
petición descuenta lo que OpenRouter cobró (`usage.cost`, razonamiento y caché incluidos), así que
los modelos caros la gastan antes — sustituye a la cuota de tokens ponderados por multiplicador de
la 0007. La **migración 0012** mueve el **catálogo de modelos** a la tabla `public.ai_models`, y la
0013 le añade precios, esfuerzo de razonamiento, modelo recomendado y sucesor de los retirados: el
proxy la lee (caché de 60 s) para la allowlist (+ alias de retirados), los precios con los que
estima cada reserva, el razonamiento que inyecta y `GET /models`, y la app descarga ese `/models` y
lo cachea — **añadir un modelo es insertar una fila** (ver "Gestionar el catálogo de modelos"
abajo). La **migración 0009** acota el coste: cada petición **reserva** antes de reenviar una
estimación de su coste (desde la 0013, RPC `reserve_ai_cost` en USD; con lock por usuario, cuota y
un máximo de peticiones simultáneas), que se **liquida** con el coste real al terminar (detalle en
`.agents/context/monetization/managed-ai.md` § "Liquidación y liberación"). Pasos del operador:

1. **Correr las migraciones 0003, 0007, 0009, 0012 y 0013** (`supabase/migrations/0003_ai_usage.sql`,
   `0007_ai_usage_weighted.sql`, `0009_ai_usage_reservations.sql`, `0012_ai_models.sql` y
   `0013_ai_cost_quota.sql`), igual que las anteriores (SQL Editor o `supabase db push`). La 0003
   crea `usage_events` + la RPC `get_month_usage`; la 0007 añade la columna `quota_tokens` y la
   cuota ponderada (hoy obsoleta); la 0009 añade a `usage_events` las columnas `pending`, `cost_usd`
   y `generation_id` y la RPC `reserve_ai_usage`; la 0012 crea `ai_models` (RLS sin políticas: solo
   la lee la función con el service role); la 0013 añade `usage_events.quota_usd`, las RPC
   `reserve_ai_cost` y `get_month_cost`, las columnas nuevas de `ai_models` y el catálogo actual
   (5 modelos; los 6 anteriores retirados con sucesor). Las RPC y columnas viejas **no se borran**.
   La **0019** (solo datos, sin redeploy) cambia `gpt-5.6-luna`/`gpt-5.6-sol` por `gpt-6-luna`/
   `gpt-6.2-sol` y retira los 5.6 con sucesor.
   ⚠️ **Orden:** la migración **antes** de `supabase functions deploy ai-proxy`, y el deploy **justo
   después** — la función nueva llama a `reserve_ai_cost` y sin ella respondería 500
   (`quota_check_failed`) a todo chat; la vieja es compatible con el esquema nuevo, pero entre la
   0013 y el redeploy sirve el catálogo nuevo **sin** alias (un build interno/QA de `main` anterior
   al catálogo en BD —b74fad0— con un modelo retirado recibe 400 `model_not_allowed` hasta el
   redeploy) y cobra con su cuota ponderada vieja: por eso la 0013 siembra `quota_multiplier`
   **realista** (deepseek 1, luna 2, haiku 1, mimo 2, sol 30), que también vale si hay que
   revertir `ai-proxy`.

2. **Crear una API key en [OpenRouter](https://openrouter.ai)** (con crédito o auto-topup) y
   configurar los secretos de la función:

   ```bash
   supabase secrets set OPENROUTER_API_KEY=<sk-or-...>
   # Opcionales. Presupuesto mensual por usuario en USD de coste real (default 2;
   # admite decimales; un valor inválido cae al default). AI_MONTHLY_TOKENS ya no se usa.
   supabase secrets set AI_MONTHLY_BUDGET_USD=2
   # SOLO emergencias: restringe el catálogo a estos ids (ver abajo); sin ella se
   # sirve el catálogo completo de la tabla ai_models
   supabase secrets set AI_ALLOWED_MODELS=deepseek/deepseek-v4.1-flash-1017,anthropic/claude-haiku-5.5
   # Máximo de peticiones simultáneas por usuario (default 3; desde la 0009):
   supabase secrets set AI_MAX_INFLIGHT=3
   ```

   > **Crédito de OpenRouter:** con el auto top-up apagado, al quedarse sin crédito OpenRouter
   > responde 402 y **todo** el plan gestionado falla (el usuario ve un 502 genérico). La función
   > lo marca en los logs con una línea propia: buscar `OPENROUTER OUT OF CREDIT (402)` en
   > Dashboard → Edge Functions → ai-proxy → Logs.

   > **`AI_ALLOWED_MODELS` es una restricción de emergencia, no el catálogo.** Si está puesta, el
   > proxy sirve solo los modelos **del catálogo** (tabla `ai_models`) cuyo id aparezca en la
   > lista, con el orden y los metadatos del catálogo — también en `GET /models`, así que la app
   > deja de ofrecerlos. **No puede añadir** modelos: un id que no esté en el catálogo se ignora
   > (no tendría precio con el que estimar la reserva). Si **ninguno** coincide (typo), la variable
   > se ignora entera y se loguea `AI_ALLOWED_MODELS matches no catalog model`, para no dejar el plan
   > sin modelos. Un alias cuyo sucesor quede fuera de la lista no se resuelve (400). Para retirar
   > un modelo lo normal es `enabled = false` + `replaced_by` en la tabla; la variable sirve cuando
   > no se puede tocar la BD. Para quitarla: `supabase secrets unset AI_ALLOWED_MODELS`.

3. **Desplegar la función** — esta SÍ con verificación de JWT (el default; a diferencia del
   webhook, aquí el caller es la app con el access token del usuario):

   ```bash
   supabase functions deploy ai-proxy
   ```

   > Desde la 0013 `GET .../ai-proxy/models` devuelve, además del `id` de cada modelo (formato lista
   > OpenAI), `images`, `recommended` y `cost_index` (cuántas veces más rápido que el recomendado
   > gasta un mensaje típico la asignación; entero ≥ 1) — **nunca** los precios. La app valida ese
   > cuerpo y lo cachea como su catálogo (también acepta el de una función pre-0013, con
   > `quota_multiplier`; si falta algún campo lo ignora y sigue con su respaldo).

   > El proxy expone además `GET .../ai-proxy/usage` (`{used, limit}`, sin gate de entitlement) que
   > alimenta la barra de consumo de la app. Para no romper los builds internos/QA anteriores a
   > b74fad0 (que pintan "X / 3M tokens"), devuelve **unidades escaladas**: `limit = 3.000.000` y
   > `used` = fracción del presupuesto en USD gastada × 3.000.000 — el porcentaje es exacto y la API
   > no expone USD (el usuario sí puede leer sus propias filas de `usage_events`, `cost_usd`/
   > `quota_usd` incluidos, por la policy de la 0003). Cada migración
   > que cambia el contrato de la función va seguida de un redeploy: primero la migración, luego el
   > deploy.

   **Gestionar el catálogo de modelos (desde la 0012; columnas de la 0013).** El catálogo es la
   tabla `ai_models` (SQL Editor; o Table Editor del Dashboard). Los cambios llegan al proxy en
   ≤ 60 s (caché por isolate) y a la app en su siguiente refresco del catálogo (al arrancar, iniciar
   sesión o abrir el asistente / Ajustes → IA — como mucho una vez cada 10 min — o al pulsar "Load"
   junto al modelo en Ajustes → IA) — sin redeploy ni release. Ojo: los builds internos/QA de
   `main` anteriores al catálogo en BD (b74fad0), con la lista hardcodeada, **nunca** ven los
   modelos nuevos:

   ```sql
   -- Añadir un modelo (DEBE soportar tool calling; images=false si no tiene visión).
   -- images es obligatorio (sin default, a propósito); quota_multiplier es obsoleto
   -- para la función actual pero NOT NULL: poner un valor realista (≈ su cost_index;
   -- lo usaría una función ai-proxy revertida). Precios = precio de LISTA de OpenRouter en USD por 1M
   -- tokens (entrada / salida): el proxy IGNORA una fila habilitada sin precio.
   -- reasoning_effort: null (default del modelo) o none|minimal|low|medium|high —
   -- el proxy lo inyecta; el cliente no puede pedir razonamiento.
   -- sort_order decide la posición en el selector (en pasos de 10).
   insert into public.ai_models
     (id, quota_multiplier, images, sort_order, price_in_usd, price_out_usd, reasoning_effort)
   values ('google/gemini-x-pro', 9, true, 45, 1.25, 10.00, null);

   -- Retirarlo (mejor que borrar) CON SUCESOR: el proxy reescribe al sucesor las
   -- peticiones que sigan llegando con el id retirado (clientes viejos, cachés).
   update public.ai_models
      set enabled = false, replaced_by = 'openai/gpt-6.2-sol'
    where id = 'google/gemini-x-pro';

   -- Actualizar precios (solo afectan a la ESTIMACIÓN de la reserva y al cost_index
   -- que ve la app; lo cobrado contra la cuota es usage.cost).
   update public.ai_models set price_in_usd = 1.00, price_out_usd = 8.00
    where id = 'google/gemini-x-pro';

   -- Cambiar el modelo recomendado (destacado en la app y referencia del cost_index).
   -- Para que además sea el de por defecto, darle el menor sort_order.
   update public.ai_models set recommended = (id = 'openai/gpt-6-luna');
   ```

   - El **primer** modelo habilitado (menor `sort_order`) es el que usa por defecto quien activa
     NoteFlow AI sin elegir (y al que cae quien tenía un modelo que ya no está en el catálogo).
   - El modelo elegido por cada usuario **no cambia** al refrescar el catálogo.
   - **Retirar con `replaced_by`** no rompe a nadie: el proxy sigue la cadena de sucesores (hasta 4
     saltos, sin ciclos) hasta un modelo servido. ⚠️ **Retirar sin sucesor** (o con un sucesor que
     tampoco se sirve) abre una ventana de 400 `model_not_allowed` para quien lo tenía
     seleccionado: en los builds anteriores a b74fad0, siempre; en las versiones nuevas, un mensaje (el
     primer 400 fuerza el refresco del catálogo y el siguiente ya sale con el primer modelo). Si es
     una emergencia de coste, retirarlo igual: el 400 no cobra nada.
   - **Constantes de respaldo:** `FALLBACK_MODEL_CATALOG` + `FALLBACK_MODEL_ALIASES`
     (`functions/ai-proxy/logic.ts`) es lo que sirve el proxy si la tabla no se puede leer o no
     tiene filas habilitadas, y `NOTEFLOW_AI_MODELS`/`NOTEFLOW_AI_MODEL_META`
     (`electron/ai/llm/presets.ts`) lo que usa la app antes de haber descargado ningún catálogo. Son
     iguales al catálogo que dejan las migraciones listadas en `CATALOG_MIGRATIONS` de
     `tests/supabase/ai-catalog-mirror.test.ts` (hoy 0013 + 0019), que lo comprueba; **no hace falta
     tocarlos al añadir modelos**. Para poner el respaldo al día con una migración de catálogo nueva:
     añadirla a esa lista y cambiar las dos constantes (la del proxy exige redeploy de `ai-proxy`).

   **Monitorización de gasto (desde la 0009).** Cada fila liquidada guarda en `cost_usd` lo que
   OpenRouter cobró por la petición (`usage.cost`, en créditos ≈ USD, sin el ~5,5 % de comisión de
   compra de crédito); desde la 0013, `quota_usd` guarda lo que esa fila carga contra la cuota (la
   estimación mientras está `pending`, el coste real al liquidar). Las filas `pending = true`
   antiguas son reservas que nunca se liquidaron (isolate matado, sin `usage`): su estimación sigue
   contando para la cuota del usuario, pero no tienen coste real conocido. En el SQL Editor:

   ```sql
   -- Gasto por mes (y reservas sin liquidar)
   select date_trunc('month', at) as mes,
          round(sum(cost_usd), 2) as usd,
          count(*) filter (where cost_usd is null and not pending) as sin_coste,
          count(*) filter (where pending) as reservas_sin_liquidar
     from public.usage_events
    group by 1 order by 1 desc;

   -- Top usuarios del mes en curso
   -- (cuota_usd = lo que cuenta contra el presupuesto: reservas pendientes incluidas)
   select user_id, round(sum(cost_usd), 4) as usd,
          round(sum(coalesce(quota_usd, cost_usd, 0)), 4) as cuota_usd,
          sum(tokens_in) as tokens_in, sum(tokens_out) as tokens_out, count(*) as peticiones
     from public.usage_events
    where at >= date_trunc('month', now())
    group by user_id order by usd desc nulls last limit 20;

   -- Gasto por modelo del mes en curso
   select model, round(sum(cost_usd), 4) as usd, count(*) as peticiones
     from public.usage_events
    where at >= date_trunc('month', now())
    group by model order by usd desc nulls last;
   ```

   **Autocompletado en el editor (migración 0018).** La función expone además `POST
   .../ai-proxy/autocomplete` (body `{ "before": string, "after"?: string, "title"?: string, "section"?:
   string, "sections"?: string[] }` — los tres últimos, opcionales, dicen de qué va la nota —; mismo token y
   entitlement que el chat): el servidor construye la petición entera (prompt, modelo, 96 tokens de
   salida, razonamiento desactivado) y devuelve el SSE de OpenRouter. Puede gastar como máximo una
   fracción del presupuesto mensual del usuario (**techo, no reserva**: el chat puede usar el 100 %,
   y lo que gasta el autocompletado cuenta dentro del total). No escribe en `usage_events`: suma en
   `public.ai_autocomplete_daily`, **una fila por usuario y día** (detalle y motivos en
   `.agents/context/monetization/managed-ai.md` § "Autocompletado en el editor"). Pasos, **en este orden**:

   ```bash
   # 1. La migración (SQL Editor o `supabase db push`). Sola NO rompe el proxy desplegado:
   #    get_month_cost / reserve_ai_cost conservan su firma.
   #    supabase/migrations/0018_ai_autocomplete.sql
   # 2. La función:
   supabase functions deploy ai-proxy
   # 3. delete-account borra también ai_autocomplete_daily: redesplegarla DESPUÉS de la migración
   #    (antes respondería 500 delete_failed a todo el mundo — ver § 9).
   supabase functions deploy delete-account
   # 4. Opcionales (estos son los defaults):
   supabase secrets set AI_AUTOCOMPLETE_MODEL=anthropic/claude-haiku-5.5
   supabase secrets set AI_AUTOCOMPLETE_SHARE=0.3   # fracción del presupuesto, en (0, 1]
   ```

   - `AI_AUTOCOMPLETE_MODEL` **no** tiene que estar `enabled` en `ai_models` ni le afecta
     `AI_ALLOWED_MODELS`. Si se cambia por un modelo más caro, darle una fila con precios en
     `ai_models` (puede quedarse `enabled = false`): es el precio de respaldo cuando OpenRouter no
     informa `usage.cost`; sin fila se usa el de Haiku 5.5 (0,10 / 0,50 USD por 1M).
   - Errores propios: 429 `autocomplete_quota_exceeded` (techo alcanzado), 429
     `monthly_quota_exceeded` (presupuesto total agotado), 400 `invalid_request`, 413
     `request_too_large` (body > 32 KiB). `GET .../ai-proxy/usage` añade `autocomplete: {used,
     limit}` en las mismas unidades escaladas (`limit` = fracción × 3.000.000).
   - ⚠️ **Tras desplegar, comprobar el razonamiento:** la función manda `reasoning: {effort:
     "none"}` para que Haiku no gaste sus tokens de salida pensando y devuelva vacío. Verificarlo con una
     sugerencia real (que no lleguen vacías, y que en el último chunk del SSE
     `usage.completion_tokens_details.reasoning_tokens` sea 0). Si
     sigue razonando, cambiarlo por `reasoning: {enabled: false}` en `buildAutocompleteBody`
     (`functions/ai-proxy/logic.ts`) y redesplegar.
   - El prompt y `max_tokens` viven en `functions/ai-proxy/logic.ts`: **cualquier cambio exige
     redesplegar `ai-proxy`** y afecta a todos los clientes, también a los antiguos. Desplegado el
     2026-11-21 (ai-proxy v20): "el resto de la frase" y 96 tokens (antes "3 a 10 palabras" y 48); las versiones
     anteriores de la app siguen recortando a 12 palabras y pidiendo tras un punto (reglas del cliente).

   ```sql
   -- Gasto de autocompletado por mes
   select date_trunc('month', day) as mes, round(sum(cost_usd), 4) as usd,
          sum(requests) as sugerencias, count(distinct user_id) as usuarios
     from public.ai_autocomplete_daily
    group by 1 order by 1 desc;

   -- Top usuarios del mes en curso (y qué parte de su presupuesto de $2 es autocompletado)
   select user_id, round(sum(cost_usd), 4) as usd, sum(requests) as sugerencias,
          round(sum(cost_usd) / nullif(sum(requests), 0), 6) as usd_por_sugerencia
     from public.ai_autocomplete_daily
    where day >= date_trunc('month', now() at time zone 'utc')::date
    group by user_id order by usd desc limit 20;
   ```

4. **Checkout de Lemon Squeezy:** copiar la URL de compra de la variante del producto AI
   (dashboard de LS → producto → Share) y pegarla en `LEMONSQUEEZY_CHECKOUT_URLS.ai` de
   `electron/cloudConfig.ts`. Mientras esté vacía, el botón "Subscribe to NoteFlow AI" de
   Settings → Account queda oculto (se muestra "Subscriptions are coming soon."). La app añade
   sola el parámetro `checkout[custom][user_id]` al abrirla.

## 7. NoteFlow Cloud (nube cifrada)

La migración 0004 crea el esquema de la nube de notas: `user_keys` (la DEK del usuario, envuelta)
y `files` (blobs cifrados por archivo). El cliente lee/escribe directamente vía PostgREST + RLS.
La migración 0005 añade el **modo de cifrado dual** (modelo Obsidian Sync): modo **managed**
(default — el usuario no guarda secretos; su DEK se deposita envuelta por la clave del operador)
y modo **e2ee** (opt-in — passphrase + recovery code; el servidor solo ve ciphertext). El modo
managed lo sirve la Edge Function `cloud-keys`. Pasos del operador:

1. **Correr las migraciones 0004, 0005, 0006, 0008 y 0011** (`supabase/migrations/0004_cloud.sql`,
   `0005_cloud_managed.sql`, `0006_cloud_realtime.sql`, `0008_cloud_seq.sql` y
   `0011_cloud_conditional_upsert.sql`), igual que las
   anteriores (SQL Editor o `supabase db push`). La 0006 añade `files` a la publicación de
   Realtime (el cliente recibe los cambios por WebSocket). La 0008 añade `files.seq`, un número de
   cambio que asigna el servidor (trigger) y que los clientes usan como cursor del pull
   incremental en lugar de `updated_at`; es aditiva (los clientes anteriores siguen funcionando).
   ⚠️ **Orden de despliegue: aplicar la 0008 ANTES de publicar la versión de la app/CLI que la
   usa** — un cliente nuevo contra un servidor sin la columna recibe 400 en el pull (error
   visible, sin pérdida de datos).

   **Migración 0011 (`0011_cloud_conditional_upsert.sql`) — subidas condicionadas.** Crea la
   función RPC `public.cloud_upsert_file(...)` por la que los clientes suben las filas de nota:
   rechaza (devuelve `false`, no escribe) una subida cuyo `updated_at` es más viejo que la versión
   que el servidor ya tiene de esa carpeta (la fila o su ancla, tombstones incluidos), para que un
   journal drenado tarde o el catch-up del primer sync de otro dispositivo no pisen ediciones ni
   borrados más recientes. `security invoker` (rige la RLS de `files`: sin suscripción → 403 como
   hasta ahora) y toma el mismo advisory lock por usuario que la 0008. Solo depende de la 0004 y la
   0008. Es **aditiva**: los clientes anteriores siguen con su upsert directo, y un cliente nuevo
   contra un servidor sin la función cae al upsert directo (sin regresión).
   ⚠️ **Orden de despliegue: aplicar la 0011 ANTES de publicar la versión de la app/CLI que la
   usa** (si no, esos clientes siguen subiendo sin condiciones hasta que se aplique):

   ```bash
   supabase db push            # aplica la 0011 (y cualquier otra pendiente)
   supabase migration list     # comprobar que 0011 figura como aplicada en remoto
   ```

   Si el remoto ya tiene migraciones con número mayor o la 0009/0010 llegan después que la 0011,
   `supabase db push` se niega a aplicar migraciones "fuera de orden": usar
   `supabase db push --include-all`. Alternativa: pegar el fichero en el SQL Editor y registrar la
   versión con `supabase migration repair --status applied 0011`.

2. **Configurar la clave del operador** para el modo managed — 32 bytes aleatorios en base64.
   Es el ÚNICO secret de esta función; quien la tenga puede descifrar las DEK de los usuarios
   managed, así que trátala como la service role key. **No rotarla a la ligera**: las DEK ya
   envueltas con la clave anterior dejarían de poder desenvolverse (los unlock managed fallarían
   con `unwrap_failed` en los logs).

   En **bash / macOS / Linux** (o Git Bash en Windows):

   ```bash
   supabase secrets set CLOUD_MANAGED_KEK=$(openssl rand -base64 32)
   ```

   En **PowerShell** (Windows no trae `openssl`; genera los 32 bytes de forma
   nativa y criptográficamente segura):

   ```powershell
   $bytes = New-Object byte[] 32
   [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
   $key = [Convert]::ToBase64String($bytes)
   supabase secrets set "CLOUD_MANAGED_KEK=$key"
   ```

   Las comillas en `"CLOUD_MANAGED_KEK=$key"` son necesarias porque el base64
   puede contener `+` `/` `=`. Verifica con `supabase secrets list` (muestra un
   digest, no el valor).

3. **Desplegar la función** — CON verificación de JWT (el default; el caller es la app con el
   access token del usuario, como el ai-proxy):

   ```bash
   supabase functions deploy cloud-keys
   ```

4. **Checkout de Lemon Squeezy (cuando se lance el plan):** copiar la URL de compra de la
   variante del producto Cloud y pegarla en `LEMONSQUEEZY_CHECKOUT_URLS.cloud` de
   `electron/cloudConfig.ts` + añadir sus variant IDs a `LEMONSQUEEZY_VARIANT_MAP` (§ 5).
   Mientras la URL esté vacía, el botón Subscribe del panel Cloud queda oculto.

La seguridad la dan las RLS policies: cada usuario solo accede a sus filas, y en `files` la
**escritura** (insert/update) exige además una suscripción `cloud`/`bundle` con
`status = 'active'` en `public.subscriptions` — la lectura y el borrado solo piden ownership,
para que un usuario con la suscripción caducada pueda seguir bajando y borrando sus datos (pero
no subiendo). En `user_keys` basta ownership en todas las operaciones (el material de claves
debe poder crearse/leerse siempre); los endpoints de `cloud-keys` tampoco exigen entitlement,
por el mismo motivo.

### 7.1 Migración 0016 — historial de versiones

La migración 0016 (`supabase/migrations/0016_cloud_file_versions.sql`) crea `public.file_versions`
y un trigger `AFTER UPDATE` sobre `files` que, cuando cambia `content_ct`, copia la fila **anterior**
(los mismos blobs cifrados: el servidor no lee nada). Guarda como mucho **una versión por fichero
cada 10 min** en ediciones normales (`reason = 'edit'`), y **siempre** antes de un borrado
(tombstone → `'delete'`) y de una reducción grande (contenido nuevo < la mitad y ≥ 1 KiB menos →
`'shrink'`). Límites por fichero: **30 días** de retención, **100 versiones** y **20 MB** (se podan
las más antiguas; la más reciente se conserva siempre, aunque ella sola pase de 20 MB). Los clientes
solo **leen** (RLS de select por dueño y dentro de la retención); nadie inserta, modifica ni borra
versiones salvo el trigger, la purga y las cascadas. No entra en la publicación de Realtime.

Es **aditiva** y puede aplicarse **ANTES de publicar ningún cliente**: el historial empieza a
acumularse en cuanto se aplica (contrato para los clientes: contra un servidor sin la migración, la
lectura recibe 404 `PGRST205` y debe tratarse como "historial no disponible").

⚠️ **Privacidad:** desde que se aplica, lo que se sobrescribe o se borra en la nube se conserva
(cifrado) hasta 30 días más. La política de privacidad de la web (`/privacy`, "hasta que los borres
o elimines tu cuenta") tiene que recogerlo antes o a la vez que se aplica en un entorno con usuarios
reales.

Pasos del operador:

1. **Aplicar la migración**, como la 0011:

   ```bash
   supabase db push            # aplica la 0016 (y cualquier otra pendiente)
   supabase migration list     # comprobar que 0016 figura como aplicada en remoto
   ```

   Si `db push` se niega por migraciones "fuera de orden", usar `supabase db push --include-all`;
   alternativa: pegar el fichero en el SQL Editor y registrar la versión con
   `supabase migration repair --status applied 0016`.

2. **Aplicar la migración 0017** (`0017_cloud_file_versions_snapshot.sql`) — **captura antes de
   restaurar.** Restaurar una versión es, para el servidor, una edición normal: por la ventana de
   10 min, el contenido que el usuario tenía justo antes podría no quedar en el historial. La 0017
   añade la RPC `public.cloud_snapshot_file(p_path_key)`, que el cliente llama antes de restaurar:
   copia la fila viva actual del fichero (solo la del propio usuario) a `file_versions` con
   `reason = 'manual'` y devuelve `true` (`false` si no existe o es un tombstone). Exige la misma
   suscripción `cloud`/`bundle` activa que la subida (si no, 403) y toma el advisory lock por usuario
   de la 0008. También añade `'manual'` al check de `reason`, un índice **único**
   `(user_id, path_key, seq)` (sustituye al índice de lista de la 0016, que pasa a ser redundante) para
   que el trigger y la RPC nunca guarden dos veces el mismo contenido, y saca la poda a la función
   interna `public.file_versions_prune(...)`.
   Es **aditiva**. ⚠️ **Orden: después de la 0016 y ANTES de publicar el cliente que usa
   `cloud_snapshot_file`.** Contra un servidor sin la función, el cliente recibe 404 `PGRST202` y
   restaura igual, sin captura previa: el riesgo es que el contenido de justo antes de restaurar no
   quede en el historial. Se aplica igual que la 0016 (`supabase db push` / `--include-all`, o el
   SQL Editor + `supabase migration repair --status applied 0017`).

3. **Redesplegar `delete-account`** (§ 9): desde este cambio borra también `file_versions` (justo
   después de `files`). La cascada desde `auth.users` ya las borraría, pero así el borrado explícito
   no deja nada atrás aunque falle el último paso.
   ⚠️ **Orden: la 0016 aplicada ANTES de este deploy.** Contra un servidor sin la tabla,
   `DELETE /rest/v1/file_versions` responde 404 `PGRST205` y la función lo convierte en 500
   `delete_failed`: el borrado de cuenta queda roto para todo el mundo.

   ```bash
   supabase functions deploy delete-account
   ```

4. **Purga de lo caducado (opcional, `pg_cron`).** La RLS ya **oculta** las versiones de más de 30
   días, pero siguen **ocupando espacio** hasta que alguien las borre; la migración no programa nada.
   Habilitar `pg_cron` (Dashboard → Database → Extensions) y:

   ```sql
   select cron.schedule('purge-file-versions', '15 4 * * *',
     $$select public.purge_file_versions()$$);
   ```

   `public.purge_file_versions()` borra lo caducado de todos los usuarios y devuelve cuántas
   versiones borró (solo la puede ejecutar el service role / el SQL Editor). Comprobar con
   `select * from cron.job;` y el historial en `cron.job_run_details`; quitarlo con
   `select cron.unschedule('purge-file-versions');`.

5. **Vigilar el espacio** (SQL Editor):

   ```sql
   -- Usuarios con más historial
   select user_id,
          count(*) as versiones,
          count(distinct path_key) as ficheros,
          pg_size_pretty(sum(size)) as bytes
     from public.file_versions
    group by user_id
    order by sum(size) desc
    limit 20;

   -- Total del historial (bytes de contenido y tamaño real de la tabla con índices y TOAST)
   select count(*) as versiones,
          pg_size_pretty(sum(size)) as contenido,
          pg_size_pretty(pg_total_relation_size('public.file_versions')) as tabla
     from public.file_versions;
   ```

6. **Ajustar los límites** (siempre en una migración nueva, nunca editando la 0016 ni la 0017):
   - **Retención:** `create or replace function public.file_versions_retention()` con el nuevo
     `interval`. La usan a la vez la RLS y la purga, así que cambian juntas.
   - **100 versiones y 20 MB:** desde la 0017 son constantes del `declare` de
     `public.file_versions_prune(uuid, text)` (la usan el trigger y `cloud_snapshot_file`); recrear
     esa función (`create or replace function`, con el mismo `security definer`, `search_path = ''`
     y el `revoke execute ... from public, anon, authenticated, service_role`) con otros valores.
   - **Ventana de 10 min y umbral de 1 KiB del `'shrink'`:** constantes del `declare` de
     `public.files_capture_version()`; recrear esa función igual (mismo `security definer`,
     `search_path = ''` y `revoke execute`), partiendo del cuerpo de la 0017 (con el
     `on conflict ... do nothing` y la llamada a la poda). El trigger no hay que tocarlo.
   - Bajar un límite **no poda de golpe** lo que ya existe: los de número/tamaño se aplican en la
     siguiente versión que se guarde de cada fichero, y la retención en la siguiente purga (en la
     lectura, la RLS la aplica al instante).

## 8. Feedback in-app (reportes de bugs / sugerencias)

El formulario **Ajustes → About → Send feedback** de la app de escritorio (`electron/feedback.ts`)
inserta cada envío en la tabla `public.feedback`. **No exige cuenta**: con sesión iniciada va con el
token del usuario (la fila guarda su `user_id`); sin sesión va como anónimo (`user_id` null).

1. **Correr la migración 0015** (`supabase/migrations/0015_feedback.sql`), igual que las anteriores
   (SQL Editor o `supabase db push`; si `db push` se niega por migraciones "fuera de orden", ver
   § 7 → `--include-all` / `supabase migration repair --status applied 0015`). Crea la tabla con
   RLS y **una sola policy, de INSERT**, para `anon` y `authenticated`, y concede INSERT solo
   sobre las columnas que manda el cliente (`id`, `created_at` y `user_id` los ponen sus defaults).
   ⚠️ **Aplicarla ANTES de publicar la versión de la app que trae el formulario**: sin la tabla,
   PostgREST responde 404 y el usuario ve "Couldn't send your feedback right now" (sin más efectos).

2. **Leer el feedback.** Ningún cliente puede leer la tabla (no hay policy de SELECT); se lee desde
   el dashboard, que usa el service role:
   - **Table Editor → `feedback`** (ordenar por `created_at` descendente), o
   - **SQL Editor**:

     ```sql
     select f.created_at, f.kind, f.message, f.contact,
            f.app_version, f.platform, f.os_version, f.locale,
            u.email as account_email
       from public.feedback f
       left join auth.users u on u.id = f.user_id
      order by f.created_at desc
      limit 100;
     ```

   `contact` es el email que el usuario escribió para que le respondas (opcional); `account_email`
   es el de su cuenta NoteFlow si envió con sesión iniciada. Las columnas de diagnóstico van a
   `null` si no marcó "Include app and system version" (opt-in, desmarcado por defecto).

3. **Borrar** (spam, pruebas): desde el Table Editor o `delete from public.feedback where ...` en
   el SQL Editor. Borrar una cuenta no borra su feedback: `user_id` pasa a `null`.

Anti-abuso: la anon key es pública, así que cualquiera puede insertar. Cada fila está acotada por
checks de longitud (mensaje ≤ 5000, email ≤ 254, diagnóstico ≤ 64/128), pero **no hay rate
limiting**. Si llegara spam, la vía es un trigger con límite por ventana de tiempo o mover el envío a
una Edge Function con captcha/limitación por IP.

## 9. Borrado de cuenta (in-app + página pública)

Google Play exige que una app que crea cuentas permita **borrarlas desde la propia app** y que haya
una **página web pública** que explique cómo pedirlo. La app móvil lo hace desde **Settings → Account
→ Delete account** llamando a la Edge Function `supabase/functions/delete-account`; la página
pública es `https://yagoid.github.io/noteflow/delete-account/` (y `/es/delete-account/`), que
también ofrece la vía por email.

**Qué hace** (`POST` sin body, `Authorization: Bearer <access token>`):

1. Resuelve al usuario por `/auth/v1/user`.
2. **Cancela en Lemon Squeezy** toda suscripción suya que LS siga cobrando (mira **todas** sus filas
   `provider='lemonsqueezy'`, también las `expired` aquí: un reembolso total la expira sin
   cancelarla en LS). Si alguna no se puede cancelar → **502 `{error:"billing_cancel_failed"}` y no
   se borra nada**. La cancelación es la normal de LS: no hay más cobros y el periodo pagado se agota.
3. Borra sus filas de `files`, `file_versions`, `user_keys`, `usage_events`,
   `ai_autocomplete_daily` y `subscriptions`
   (service role, filtro explícito por `user_id`; `file_versions` justo después de `files`, para que
   ninguna subida concurrente genere versiones nuevas). NoteFlow Cloud no usa Storage: los blobs
   cifrados viven en `files` (y su historial en `file_versions`, migración 0016).
4. Borra el usuario de Auth (`DELETE /auth/v1/admin/users/<id>`). Las tablas tienen además
   `on delete cascade` a `auth.users`.

Respuestas: 200 `{ok:true}` · 401 `missing_token`/`invalid_token` · 502 `billing_cancel_failed` ·
500 `not_configured`/`auth_unreachable`/`query_failed`/`delete_failed` (todas con `message`). Es
**idempotente**: reintentar tras un fallo a medias termina el trabajo, y un reintento tras un
borrado completo (el token sigue siendo válido pero su usuario ya no existe) responde 200.

**Qué NO borra:** las filas de `feedback` (pasan a `user_id = null`: reportes anónimos), el
historial de pedidos/clientes de Lemon Squeezy (es el Merchant of Record y conserva sus registros
fiscales) y, por supuesto, las notas locales de los dispositivos del usuario.

Pasos del operador:

1. **Secretos:** usa el mismo `LEMONSQUEEZY_API_KEY` (live) que `billing-portal` (§ 5.1). Si ya está
   puesto no hay nada que hacer; si no:

   ```bash
   supabase secrets set LEMONSQUEEZY_API_KEY=<api-key-de-live>
   ```

   ⚠️ Si LS responde **404** a cualquiera de sus suscripciones (key de **test mode**, o una fila de
   test que quedó en la tabla al pasar a live), la función se niega a borrar la cuenta
   (`billing_cancel_failed`, log `not found in Lemon Squeezy (test-mode row or wrong API key?)`),
   también si la fila está `expired`: un reembolso total la expira aquí sin cancelarla en LS. Es a
   propósito: nunca borrar dejando a alguien pagando. Arreglo: corregir la key o borrar la fila de
   test, y que el usuario reintente.

2. **Redesplegar `billing-webhook`** (desde este cambio responde 200 `ignored` a los eventos de LS
   que llegan después de borrar la cuenta — `subscription_cancelled`/`subscription_expired` con el
   `user_id` ya borrado violan la FK y antes dejaban a LS reintentando con 500). Si el estado **crudo**
   de LS de ese evento **no** es `cancelled`/`expired` (un checkout pagado después del borrado, una
   suscripción reanudada desde el portal de LS, un `user_id` ajeno), también responde 200 pero loguea
   a nivel **error** `… CANCEL subscription <id> in Lemon Squeezy (it may keep charging)`: buscar esa
   línea en los logs de `billing-webhook` y cancelarla a mano en LS:

   ```bash
   supabase functions deploy billing-webhook --no-verify-jwt
   ```

3. **Desplegar la función** — CON verificación de JWT (el default). ⚠️ **Antes, las migraciones
   0016 y 0018 aplicadas** (§ 7.1 y § 6): la función borra también `file_versions` y
   `ai_autocomplete_daily`, y contra un servidor sin alguna de esas tablas
   responde 500 `delete_failed` a todo el mundo:

   ```bash
   supabase functions deploy delete-account
   ```

4. **Comprobar** con una cuenta **de pruebas** (¡borra de verdad!; sin token → 401 `missing_token`):

   ```bash
   curl -sX POST https://<project-ref>.supabase.co/functions/v1/delete-account \
     -H "Authorization: Bearer <access-token-de-prueba>" -H "apikey: <anon-key>"
   # → {"ok":true}
   ```

   Logs: Dashboard → Edge Functions → delete-account → Logs (`delete-account: cancelled Lemon
   Squeezy subscription …`, `delete-account: deleted user …`).

5. ⚠️ **Retención de los logs de Auth (lo promete la web).** `/privacy` §13 y `/delete-account`
   dicen que los registros de seguridad (eventos de inicio de sesión, IP) se borran **en ≤ 90 días**.
   Los logs de plataforma de Supabase ya caducan solos (según el plan, muy por debajo de 90 días),
   pero GoTrue además escribe cada evento de Auth en la tabla **`auth.audit_log_entries`**, que
   **no caduca nunca** y que el borrado de un usuario **no limpia** (guarda su email en el payload).
   Elegir una de las dos (una vez):
   - Dashboard → **Authentication → Audit Logs** (o *Settings*): desactivar la escritura de los audit
     logs en la base de datos (siguen visibles en el Logs Explorer, con su retención limitada); o
   - con `pg_cron` (Dashboard → Database → Extensions), una purga diaria:

     ```sql
     select cron.schedule('purge-auth-audit-log', '30 4 * * *',
       $$delete from auth.audit_log_entries where created_at < now() - interval '90 days'$$);
     ```

**Peticiones por email** (usuarios sin la app, o que no pueden iniciar sesión): la página pública
dirige a yago.igle@gmail.com. Verificar que el remitente es el dueño de la cuenta (p. ej. pedirle que
responda desde esa dirección) y entonces, en este orden: cancelar sus suscripciones en LS (dashboard →
Subscriptions → *Cancel subscription*), y borrar el usuario en Dashboard → **Authentication → Users →
… → Delete user** (las tablas caen por `on delete cascade`; `feedback` queda anónimo). Plazo
comprometido en la página: **30 días**.
