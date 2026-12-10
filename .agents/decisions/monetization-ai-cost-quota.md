# La cuota de NoteFlow AI es un presupuesto de coste real en USD

Fecha: 2026-10-24 · Ámbito: `supabase/functions/ai-proxy`

## Decisión

Cada usuario tiene un presupuesto mensual de coste real (`AI_MONTHLY_BUDGET_USD`, $2), medido con el
`usage.cost` que devuelve OpenRouter en cada petición. La web habla de "asignación mensual medida por
el coste de cada petición" y no publica la cifra. Si cambian precios o planes, se ajusta la variable.

## Motivo

Con la mezcla agéntica típica (90 % entrada), el coste de agotar una cuota de tokens dependía por
completo del modelo: de ~$0,3 a ~$7,6, y hasta ~$15,8 en el peor caso, por encima del neto de
cualquier plan. Medido en coste real, lo que cuesta un usuario queda acotado por construcción sea
cual sea el modelo: $2 + ~5,5 % de comisión de OpenRouter al comprar crédito ≈ $2,11, más el error de
estimación de las peticiones en vuelo una vez al mes. El neto por suscriptor tras IVA del 21 % y
Lemon Squeezy es ≈ €4,09/mes en el plan mensual y ≈ €3,11/mes en el anual (cálculo de la fecha), así
que deja margen en los dos. `usage.cost` ya incluye razonamiento, caché y tarifas punta.

## Descartado

- Cuota de 3M tokens ponderados con multiplicadores por modelo (×1/×2/×6): se desalineaba de los
  precios (Haiku a ×1 hacía perder dinero al agotarla; Kimi a ×6 daba ~33 mensajes al mes) y había
  que recalcular multiplicadores con cada cambio de precio.
