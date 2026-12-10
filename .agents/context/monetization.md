# NoteFlow — Monetización: cuenta, IA gestionada y nube

- [Estado y mapa del área](#estado-y-mapa-del-área)
- [Visión de producto](#visión-de-producto)
- [Precios](#precios)
- [Backend: Supabase](#backend-supabase)
- [Roadmap y huecos abiertos](#roadmap-y-huecos-abiertos)

## Estado y mapa del área

Las fases 4.0 (cuenta + entitlements + pagos) y 4.1 (IA gestionada) están en producción con Lemon
Squeezy en live mode; la nube (4.2) también. Las opciones gratuitas (IA local o con key propia,
GitHub Sync) se mantienen: los planes suman, no sustituyen.

| Tema | Fichero |
|---|---|
| Cuenta NoteFlow, sesión, entitlements, Lemon Squeezy, webhook, portal, cambio a Bundle, borrado de cuenta | `.agents/context/monetization/account.md` |
| Ofertas de planes en la UI y encendido/apagado automático por entitlement | `.agents/context/monetization/plans.md` |
| NoteFlow AI: proxy `ai-proxy`, catálogo, cuota por coste, autocompletado, preset `noteflow` | `.agents/context/monetization/managed-ai.md` |
| NoteFlow Cloud (nube cifrada managed/e2ee) | `.agents/context/cloud/overview.md` |

Decisiones de proveedor: `.agents/decisions/monetization-supabase-backend.md`,
`.agents/decisions/monetization-lemon-squeezy-mor.md`. La IA gestionada usa OpenRouter como único
upstream (`.agents/context/monetization/managed-ai.md` § "Upstream OpenRouter").

## Visión de producto

Dos áreas de suscripción (mensual/anual) para el usuario que no quiere configurar nada:

1. **NoteFlow AI** — LLM gestionado por NoteFlow: sin Ollama ni API keys de terceros. Se suma a las
   opciones gratuitas (local / key propia), no las sustituye.
2. **NoteFlow Cloud** — nube de notas superior al GitHub Sync gratuito: sync en tiempo real (push
   por websocket), sin push/pull manual, e historial de versiones por sección dentro de la app (30
   días, comparar y restaurar) frente a los commits en bruto del repo. Futuro no-foco: compartir
   notas entre usuarios.

### Ventajas de Cloud que comunican la app y la web

Sync automática entre dispositivos · cifrado a elegir (Estándar o Privado de extremo a extremo) ·
historial de versiones de cada sección, 30 días, restaurable en la app · nada que configurar (sin
repositorio de GitHub). Esta lista está escrita en varios sitios que deben decir lo mismo:
`src/i18n/{en,es}/settings.ts` (`planBenefits.cloud`, `sync.choiceCloud.points`,
`plans.addValue.cloud`) y `docs/src/i18n/docs/pricing.{en,es}.ts` (`cloud.bullets`, `compare.rows`).

## Precios

Publicados en la app (Ajustes → Cuenta y el detalle de cada plan, ver
`.agents/context/monetization/plans.md` § "Bloque de planes") y en `/pricing` de la web. EUR, IVA
incluido:

| Plan | Mensual | Anual |
|---|---|---|
| NoteFlow AI | €5.99 | €49.99 |
| NoteFlow Cloud | €3.99 | €39.99 |
| NoteFlow Bundle (AI + Cloud) | €7.99 | €79.99 |

- **Fuente de verdad:** el precio que cobra es siempre el del checkout de Lemon Squeezy. Las cifras de
  display viven en `src/lib/subscriptionPlans.ts` (`SUBSCRIPTION_PRICES`, números en EUR) y en la
  web; al cambiar un precio en LS hay que cambiar ambos. Los derivados (ahorro anual, ahorro del
  Bundle, diferencial de la mejora a Bundle) se calculan ahí, no se escriben a mano en los textos.
- **Bundle:** una fila `product='bundle'` concede las dos entitlements (`electron/entitlements.ts`).
- **Una URL de checkout por producto y el periodo se elige en el checkout:** la página de pago de LS
  de cada producto trae su selector Monthly/Yearly. Por eso la app no tiene interruptor de periodo
  propio (uno que no llegase al pago sería engañoso) y dice "You pick monthly or yearly on the
  payment page". Preseleccionar el anual exigiría los IDs de variante en el cliente (hoy solo están
  en los secretos de Supabase) y `?variant=` en la URL.
- **Interruptor de venta:** `LEMONSQUEEZY_CHECKOUT_URLS` en `electron/cloudConfig.ts`. Una URL vacía
  deja ese plan en "Coming soon" en vez del botón de pago. Las URLs son `/checkout/buy/<slug>` de la
  variante Monthly de cada producto, no el slug del producto.

## Backend: Supabase

Backend único: Auth (email + OTP) para la cuenta, Postgres + RLS para entitlements, ficheros cifrados
de Cloud y medición de la IA, Realtime para el push de Cloud, Edge Functions (Deno) para el proxy LLM
y los webhooks, Storage para blobs futuros. Decisión: `.agents/decisions/monetization-supabase-backend.md`.

Sin `@supabase/supabase-js`: GoTrue (Auth) y PostgREST son REST puro vía `fetch` desde el proceso main.
Las Edge Functions son Deno sin dependencias, con la lógica pura en `logic.ts` (fetch inyectado) y
testeada desde `tests/supabase/`. Pasos del operador para un proyecto nuevo: `supabase/README.md`.

### Límites conocidos de Supabase

- **Coste:** plan Pro (~25 $/mes) más egress cuando haya usuarios reales. Las notas con imágenes
  base64 embebidas engordan filas y egress: si pesa, poner un tope por fichero o mover blobs a Storage.
- **Realtime:** `postgres_changes` escala regular con muchos suscriptores; si crece, migrar a canales
  broadcast por usuario (el cliente emite tras cada upsert).
- **Edge Functions:** wall clock de 150-400 s y poca CPU. Basta para el proxy (I/O), pero un chat muy
  largo puede rozarlo; si molesta, mover solo el proxy a Cloudflare Workers.
- **Los access tokens de Auth caducan en ~1 h:** todo cliente pide un access token fresco por
  petición; nunca se guarda el JWT como si fuera una API key estática.

## Roadmap y huecos abiertos

- **Futuro (4.3):** compartir notas entre usuarios y, quizá, acceso web.
- **Cambio a Bundle sin probar con un cambio de plan real** y riesgo de `past_due` tras el cobro
  inmediato sin mitigar: `.agents/context/monetization/account.md` § "Riesgos abiertos del cambio de plan".
- **Errores del proxy en el chat:** el cliente no limita las imágenes para el preset `noteflow` ni
  traduce varios códigos del proxy: `.agents/context/monetization/managed-ai.md` § "Hueco abierto: imágenes y errores sin traducir".
- **Reconciliación de suscripciones:** la revisión manual de `expire_stale_subscriptions` está
  documentada pero no agendada (`.agents/context/monetization/account.md` § "Reconciliación manual").
- **Modelo retirado en el cliente:** el cliente cae al modelo recomendado en vez de seguir
  `replaced_by` (`.agents/context/monetization/managed-ai.md` § "Rotación del catálogo en el cliente").
