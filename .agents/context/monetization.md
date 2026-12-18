# NoteFlow — Monetización: cuenta y nube

- [Estado y mapa del área](#estado-y-mapa-del-área)
- [Visión de producto](#visión-de-producto)
- [Precios](#precios)
- [Backend: Supabase](#backend-supabase)
- [Roadmap y huecos abiertos](#roadmap-y-huecos-abiertos)

## Estado y mapa del área

La cuenta (entitlements y pagos con Lemon Squeezy en live mode) y la nube están en producción.
NoteFlow Cloud es el único plan de pago: el plan de IA gestionada (NoteFlow AI) y el Bundle se
retiraron (`.agents/decisions/monetization-ai-retired.md`). La IA es siempre del usuario (su
suscripción de ChatGPT, Claude o Copilot, su API key u Ollama) y GitHub Sync sigue gratis.

| Tema | Fichero |
|---|---|
| Cuenta NoteFlow, sesión, entitlements, Lemon Squeezy, webhook, portal, borrado de cuenta | `.agents/context/monetization/account.md` |
| Ofertas de planes en la UI y encendido/apagado automático por entitlement | `.agents/context/monetization/plans.md` |
| NoteFlow Cloud (nube cifrada managed/e2ee) | `.agents/context/cloud/overview.md` |

Decisiones de proveedor: `.agents/decisions/monetization-supabase-backend.md`,
`.agents/decisions/monetization-lemon-squeezy-mor.md`.

## Visión de producto

Una suscripción (mensual/anual) para el usuario que no quiere configurar nada: **NoteFlow Cloud**,
nube de notas superior al GitHub Sync gratuito: sync en tiempo real (push por websocket), sin
push/pull manual, e historial de versiones por sección dentro de la app (30 días, comparar y
restaurar) frente a los commits en bruto del repo. Futuro no-foco: compartir notas entre usuarios.

### Ventajas de Cloud que comunican la app y la web

Sync automática entre dispositivos · cifrado a elegir (Estándar o Privado de extremo a extremo) ·
historial de versiones de cada sección, 30 días, restaurable en la app · nada que configurar (sin
repositorio de GitHub). Esta lista está escrita en varios sitios que deben decir lo mismo:
`src/i18n/{en,es}/settings.ts` (`planBenefits.cloud`, `sync.choiceCloud.points`) y `docs/src/i18n/docs/pricing.{en,es}.ts` (`cloud.bullets`, `compare.rows`).

## Precios

Publicados en la app (Ajustes → Cuenta y el detalle de cada plan, ver
`.agents/context/monetization/plans.md` § "Bloque de planes") y en `/pricing` de la web. EUR, IVA
incluido:

| Plan | Mensual | Anual |
|---|---|---|
| NoteFlow Cloud | €3.99 | €39.99 |

- **Fuente de verdad:** el precio que cobra es siempre el del checkout de Lemon Squeezy. Las cifras de
  display viven en `src/lib/subscriptionPlans.ts` (`SUBSCRIPTION_PRICES`, números en EUR) y en la
  web; al cambiar un precio en LS hay que cambiar ambos. El ahorro anual se calcula ahí, no se escribe
  a mano en los textos.
- **Filas antiguas:** una fila `product='bundle'` concede Cloud y una `'ai'` no concede nada
  (`electron/entitlements.ts`).
- **Una URL de checkout por producto y el periodo se elige en el checkout:** la página de pago de LS
  de cada producto trae su selector Monthly/Yearly. Por eso la app no tiene interruptor de periodo
  propio (uno que no llegase al pago sería engañoso) y dice "You pick monthly or yearly on the
  payment page". Preseleccionar el anual exigiría los IDs de variante en el cliente (hoy solo están
  en los secretos de Supabase) y `?variant=` en la URL.
- **Interruptor de venta:** `LEMONSQUEEZY_CHECKOUT_URLS` en `electron/cloudConfig.ts`. Una URL vacía
  deja el plan en "Coming soon" en vez del botón de pago. La URL es `/checkout/buy/<slug>` de la
  variante Monthly, no el slug del producto; de ella sale también la URL del portal de la store.

## Backend: Supabase

Backend único: Auth (email + OTP) para la cuenta, Postgres + RLS para entitlements y ficheros
cifrados de Cloud, Realtime para el push de Cloud, Edge Functions (Deno) para los webhooks, el portal
de facturación, las claves de Cloud y el borrado de cuenta, Storage para blobs futuros. Las tablas de
la IA retirada (`usage_events`, `ai_models`) siguen en la base sin uso; qué retirar en producción:
`supabase/README.md` § "6. NoteFlow AI y Bundle (retirados)". Decisión:
`.agents/decisions/monetization-supabase-backend.md`.

Sin `@supabase/supabase-js`: GoTrue (Auth) y PostgREST son REST puro vía `fetch` desde el proceso main.
Las Edge Functions son Deno sin dependencias, con la lógica pura en `logic.ts` (fetch inyectado) y
testeada desde `tests/supabase/`. Pasos del operador para un proyecto nuevo: `supabase/README.md`.

### Límites conocidos de Supabase

- **Coste:** plan Pro (~25 $/mes) más egress cuando haya usuarios reales. Las notas con imágenes
  base64 embebidas engordan filas y egress: si pesa, poner un tope por fichero o mover blobs a Storage.
- **Realtime:** `postgres_changes` escala regular con muchos suscriptores; si crece, migrar a canales
  broadcast por usuario (el cliente emite tras cada upsert).
- **Los access tokens de Auth caducan en ~1 h:** todo cliente pide un access token fresco por
  petición; nunca se guarda el JWT como si fuera una API key estática.

## Roadmap y huecos abiertos

- **Futuro (4.3):** compartir notas entre usuarios y, quizá, acceso web.
- **Reconciliación de suscripciones:** la revisión manual de `expire_stale_subscriptions` está
  documentada pero no agendada (`.agents/context/monetization/account.md` § "Reconciliación manual").
