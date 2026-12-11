-- NoteFlow — Fase 4.1 (NoteFlow AI): catálogo — los GPT 5.6 dejan paso a los GPT 6.x
--
-- Cambio SOLO de datos en public.ai_models (0012 + 0013): ni esquema, ni RPC, ni
-- redeploy de ai-proxy (lee la tabla con una caché de 60 s) ni release de la app (la
-- descarga en GET /models). Nada actualiza este catálogo solo: se cambia a mano.
--
--   * Entran openai/gpt-6-luna (sustituye a gpt-5.6-luna) y openai/gpt-6.2-sol
--     (sustituye a gpt-5.6-sol), en la misma posición del selector que su predecesor y
--     con el mismo esfuerzo de razonamiento (luna: el del modelo; sol: 'low').
--     Los dos con tool calling y visión. Precios de lista de OpenRouter (USD / 1M
--     tokens de entrada / salida) consultados el 2026-12-02: gpt-6-luna 0,10 / 0,50
--     (antes 0,20 / 1,20) y gpt-6.2-sol 2 / 10 (gpt-5.6-sol estaba a 4 / 20 en la
--     tabla y hoy lista a 5 / 30).
--   * quota_multiplier (obsoleto, NOT NULL) = el cost_index que el proxy calcula para
--     este catálogo (typicalMessageCost frente a deepseek, el recomendado): luna 1,
--     sol 14 — por si alguna vez corre una ai-proxy revertida, como en la 0013.
--   * Salen gpt-5.6-luna y gpt-5.6-sol: `enabled = false` + `replaced_by` = su
--     sucesor, así el proxy reescribe las peticiones que sigan llegando con esos ids
--     (cachés de catálogo, builds viejos). grok-4.5 y kimi-k3 (retirados en la 0013
--     con sucesor gpt-5.6-sol) siguen la cadena hasta gpt-6.2-sol (2 saltos, dentro de
--     MAX_ALIAS_HOPS). OJO: la app NO recibe los alias (GET /models no los lleva) —
--     quien tenga elegido un 5.6 pasa al PRIMER modelo del catálogo (deepseek), no a su
--     sucesor (effectiveModel en electron/ai/llm/index.ts). Aceptado por el propietario.
--
-- Las copias de RESPALDO en código (FALLBACK_MODEL_CATALOG + FALLBACK_MODEL_ALIASES de
-- ai-proxy/logic.ts y NOTEFLOW_AI_MODELS de electron/ai/llm/presets.ts) se pusieron después
-- al día con este catálogo (tests/supabase/ai-catalog-mirror.test.ts aplica 0013 + 0019);
-- solo se usan sin tabla o sin catálogo descargado (ver supabase/README.md § 6).
--
-- Idempotente: re-ejecutarla deja el mismo estado.

-- Primero los sucesores: replaced_by es una FK a public.ai_models(id).
insert into public.ai_models
  (id, quota_multiplier, images, enabled, sort_order, price_in_usd, price_out_usd, reasoning_effort, recommended)
values
  ('openai/gpt-6-luna',    1, true, true, 20, 0.10, 0.50,  null,  false),
  -- El más listo y el más caro del catálogo: gasta la asignación mucho antes.
  ('openai/gpt-6.2-sol',  14, true, true, 50, 2.00, 10.00, 'low', false)
on conflict (id) do update set
  quota_multiplier = excluded.quota_multiplier,
  images           = excluded.images,
  enabled          = excluded.enabled,
  sort_order       = excluded.sort_order,
  price_in_usd     = excluded.price_in_usd,
  price_out_usd    = excluded.price_out_usd,
  reasoning_effort = excluded.reasoning_effort,
  recommended      = excluded.recommended;

-- Retirados, con sucesor (el proxy reescribe sus peticiones).
update public.ai_models as m
   set enabled = false,
       replaced_by = v.successor
  from (values
    ('openai/gpt-5.6-luna', 'openai/gpt-6-luna'),
    ('openai/gpt-5.6-sol',  'openai/gpt-6.2-sol')
  ) as v(id, successor)
 where m.id = v.id;
