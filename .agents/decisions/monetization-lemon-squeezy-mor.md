# Cobrar con Lemon Squeezy como Merchant of Record

Fecha: 2026-07 · Ámbito: `supabase/functions/billing-webhook`

## Decisión

Los pagos van por Lemon Squeezy como Merchant of Record (~5 % + 0,50 por transacción). El checkout
se abre en el navegador y la app solo conoce el resultado a través del webhook, que escribe la tabla
`subscriptions` agnóstica al proveedor. Los precios se publican con IVA incluido ("tax-inclusive
pricing" activado en la store).

## Motivo

Como vendedor particular o autónomo en España, con un MoR el vendedor legal es Lemon Squeezy, que
gestiona el IVA de cada país de la UE. Con IVA incluido el cliente paga exactamente la cifra
publicada (lo exige la LSSI, art. 10.1.f) y lo que varía con el país es el neto. Como la tabla
`subscriptions` no depende del proveedor, cambiar de MoR solo toca el webhook y las funciones de
billing, no el cliente.

## Descartado

- Stripe directo: obliga a darse de alta en OSS/VIES y declarar el IVA por país.
