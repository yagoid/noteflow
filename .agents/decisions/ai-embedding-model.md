# El índice semántico usa paraphrase-multilingual-mpnet-base-v2 por defecto

Fecha: 2026-06 · Ámbito: `electron/ai/protocol.ts` (`DEFAULT_AI_MODEL`)

## Decisión

El modelo de embeddings por defecto es `Xenova/paraphrase-multilingual-mpnet-base-v2` (768-d),
local con Transformers.js. La dimensión se detecta del modelo, así que `settings.ai.modelId` admite
cualquier otro y cambiarlo reindexa solo.

## Motivo

Benchmark con las notas reales del usuario (ES + EN + código, la tubería de producción: mean pooling,
L2, centrado por la media global), en `scripts/ai-bench.cjs` → `scripts/bench-out/REPORT.md`. mpnet
tiene la menor anisotropía (0,326: los vectores se reparten y discrimina mejor) y mantiene los
clusters de cada proyecto apretados a la vez que saca los cruces correctos entre proyectos, que es lo
que da valor al cerebro. El tamaño (768 frente a 384) es irrelevante a esta escala.

## Descartado

- `multilingual-e5-small` / `-base`: lo meten todo en un cono (anisotropía 0,81–0,83) y fallan los
  cruces entre proyectos; e5-base no mejora a small y pesa el doble.
- `paraphrase-multilingual-MiniLM-L12-v2` (384-d): separa mucho pero agrupa por registro (todas las
  secciones tipo prompt juntas aunque sean de proyectos distintos). Queda como alternativa rápida.
