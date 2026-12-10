# Supabase como backend único de la cuenta, la IA gestionada y la nube

Fecha: 2026-07 · Ámbito: `supabase/`

## Decisión

Un solo proyecto Supabase cubre todo el backend de pago: Auth (email + OTP) para la cuenta,
Postgres + RLS para entitlements, ficheros cifrados de Cloud y medición de la IA, Realtime para el
push de Cloud, Edge Functions para el proxy LLM y los webhooks, y Storage para blobs futuros. El
cliente habla con GoTrue y PostgREST por REST desde el proceso main, sin `@supabase/supabase-js`.

## Motivo

Un desarrollador solo no puede operar infraestructura propia. Supabase junta todas las piezas en un
proyecto y debajo es Postgres, así que es portable y self-hosteable si un día hay que salir. Sus
límites conocidos (coste del plan Pro y egress, escala de `postgres_changes`, wall clock de las Edge
Functions, tokens de 1 h) están en `.agents/context/monetization.md` § "Límites conocidos de Supabase",
con la salida prevista para cada uno.

## Descartado

- VPS propio con Node y Postgres: más control, demasiada operación para una persona.
- Cloudflare Workers para todo: fragmenta la infraestructura, porque auth y base de datos seguirían
  haciendo falta aparte. Queda como salida solo para el proxy si el wall clock de las Edge Functions
  molesta.
