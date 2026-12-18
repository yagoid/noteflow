# Retirada de NoteFlow AI y del Bundle: Cloud es el único plan de pago

Fecha: 2026-12-18 · Ámbito: `electron/entitlements.ts`, `src/lib/subscriptionPlans.ts`,
`electron/ai/llm/`, `supabase/functions/`

## Decisión

NoteFlow deja de vender IA. El asistente usa solo lo del usuario: la suscripción de ChatGPT, Claude o
Copilot que ya paga, su API key o un modelo local (Ollama). Se quitan el preset gestionado
`noteflow`, el proxy `ai-proxy` con su cuota y su catálogo, la barra de uso, el Bundle y el cambio de
plan a Bundle. NoteFlow Cloud queda como único plan de pago; las filas `bundle` que existan siguen
concediendo Cloud. Las tablas de la IA siguen en la base de datos (sin migración que las borre).

## Motivo

- Poco valor frente a las opciones gratis, que la app ya ofrecía: con la suscripción de ChatGPT,
  Claude o Copilot, una key propia u Ollama, era difícil que alguien pagase el plan.
- Quitar complejidad de gestión: proxy, cuota por coste, catálogo de modelos que revisar, saldo de
  OpenRouter que recargar y un cambio a Bundle que nunca se probó con un cobro real.
- Sin suscriptores de pago salvo el propio propietario: se retira de una vez, sin transición.

## Descartado

- Mantener NoteFlow AI solo dentro de un Bundle: conserva toda la complejidad del proxy para el
  mismo poco valor.
- Retirar también el autocompletado del editor: se conserva inactivo (cliente, extensión, ajuste y
  tests), pendiente de conectarlo a los proveedores del usuario
  (`.agents/context/ai/autocomplete.md` § "Estado: inactivo, a la espera de proveedor").
