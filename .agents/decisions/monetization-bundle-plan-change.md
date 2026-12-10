# Pasar al Bundle con AI o Cloud ya pagado es un cambio de plan, no un segundo checkout

Fecha: 2026-11 · Ámbito: `supabase/functions/billing-change-plan`

## Decisión

Con exactamente una suscripción mejorable de AI o Cloud, la única oferta del otro producto es cambiar
esa suscripción a la variante de Bundle del mismo intervalo (`PATCH` en Lemon Squeezy con
`invoice_immediately: true`), confirmado en la app con el aviso de prorrateo. Si la suscripción no es
mejorable (comp manual, dos filas del mismo producto), el otro producto se ofrece suelto. Dos
suscripciones sueltas AI + Cloud no se fusionan automáticamente: se hace a mano si el cliente lo pide.

## Motivo

Un checkout de Bundle encima de un plan ya pagado crea una segunda suscripción que cobra dos veces
ese producto. El cobro inmediato de la diferencia impide mejorar, usar el Bundle y cancelar antes de
renovar sin pagarla. Comprar el otro producto suelto nunca cobra dos veces el mismo producto, pero
cuesta más que el Bundle (9,98 €/mes frente a 7,99 €), así que solo se ofrece cuando el cambio de
plan no es posible.

## Descartado

- Ofrecer el checkout del Bundle con un aviso de "cancela tu plan actual": deja el doble cobro en
  manos del usuario.
- Ofrecer además el otro producto suelto junto a la mejora: más caro que el Bundle.
- Escribir `subscriptions` desde la función: el webhook ya actualiza la misma fila con el evento de
  cambio de plan y debe seguir siendo el único escritor.
