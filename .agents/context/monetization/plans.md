# Planes en la UI y activación por entitlement

- [Bloque de planes](#bloque-de-planes)
- [Auto-activación y apagado por entitlement](#auto-activación-y-apagado-por-entitlement)
  - [Al iniciar sesión](#al-iniciar-sesión)
  - [Al comprar con la sesión iniciada](#al-comprar-con-la-sesión-iniciada)
  - [Al confirmar la pérdida](#al-confirmar-la-pérdida)

Precios y checkout: `.agents/context/monetization.md` § "Precios". Estado de la cuenta y entitlements:
`.agents/context/monetization/account.md`.

## Bloque de planes

Piezas en `src/components/Settings/PlanOffers.tsx` + `planOffersShared.ts`; reglas en
`src/lib/subscriptionPlans.ts`.

**Principio de producto:** a quien acaba de instalar no se le planta un precio. Las opciones (también
las gratis) se comparan al mismo nivel, primero el valor y después un solo precio; a quien ya paga no
se le pone delante el precio de una mejora que no ha pedido. Los precios están siempre visibles, pero
son secundarios.

**Una sola respuesta para todas las superficies:** `productOffer(account, 'cloud')` devuelve
`'unknown'` (plan sin verificar → `PlanUnknownNotice`, ninguna oferta: riesgo de cobrar dos veces),
`'owned'` o `'checkout'`. Cloud es el único producto a la venta. Si `!account.configured` (build sin
Supabase) no se anuncia ningún precio.

### Etiquetas de precio

`useOfferTag` + `PlanTag` en las cards que comparan rutas de Ajustes → Sync: precio mensual
(checkout), "In your plan" (owned), nada si el plan es desconocido. Las rutas gratis llevan "Free".

### Detalle del plan

`PlanDetail` (Cloud en Ajustes → Sync):
beneficios a la izquierda (`t.settings.planBenefits[product]` + qué se conserva al cancelar) y una
caja de plan con el precio mensual, el anual con su ahorro y la acción:

- **Sin sesión, el inicio de sesión va inline** (`SignInInline`): nadie sale de la pantalla para
  iniciar sesión.
- Con sesión, "Continue to payment" → `account:open-checkout`; sin URL en la build, "Coming soon".
- Columnas con `flex-wrap` + `flex-basis` + `min-w-0`, no breakpoints de viewport: la ventana de
  Ajustes es redimensionable y no dice nada del ancho del panel.

### Ajustes → Cuenta

`AccountPanel` (el id interno de la sección sigue siendo `account`): arriba la tarjeta "Your plan"
(Free, el plan de pago con "Manage subscription", o `PlanUnknownNotice`).

- **Plan Free:** "Optional upgrade" con una fila compacta de Cloud, su precio pequeño y "View", que
  navega al detalle (`SettingsIntent { offer: 'cloud' }` → Ajustes → Sync con el detalle abierto).
- **Con Cloud:** nada que vender.
- Sin sesión, al pie "Already have a subscription?" + `SignInInline`.

## Auto-activación y apagado por entitlement

La app enciende sola NoteFlow Cloud cuando el usuario lo tiene pagado (entitlement `cloud`, también
por una fila `bundle` antigua) en dos momentos, y lo apaga sola cuando confirma que la entitlement se
perdió. El asistente de IA no depende de la cuenta: la cuenta nunca toca `settings.aiLlm`. Lógica pura en `electron/accountTransition.ts`
(`planAccountTransition`, `stepEntitlementBaseline`, `planEntitlementSurfaces`, testeada en
`tests/electron/accountTransition.test.ts`); la aplica `handleAccountStatusChanged` en
`electron/main.ts`. Todo se escribe **antes** de emitir `account:status-changed`, para que el
renderer recargue ya con el estado final.

### Al iniciar sesión

Una transición real signed-out → signed-in **dentro del proceso** (`verifyOtp`) activa lo pagado,
sea primer login, dispositivo nuevo o vuelta de la misma cuenta (`planAccountTransition`; ver
`.agents/context/cloud/settings.md` § "Cerrar sesión"). Una sesión restaurada del disco al arrancar
**no** es un login: a quien apagó Cloud no se le vuelve a encender en cada arranque.

### Al comprar con la sesión iniciada

La transición `false→true` de `cloud` dentro de la misma sesión del proceso activa Cloud por el mismo
camino que la activación por login (`applyAccountTransition` con `enableCloud`). Para no forzar el
cambio en cada arranque de un usuario ya suscrito hay una **baseline por identidad**
(`entitlementBaseline = {identity, cloud}`):

- Se fija en la primera observación **fresca** de cada identidad (primer fetch OK tras el boot o tras
  `verifyOtp`) sin disparar nada.
- Las entitlements desconocidas y las restauradas de la cache en disco no son observaciones frescas:
  ni fijan ni mueven la baseline.
- **Se re-arma en cada cambio de `signedIn`/email.** Sin ese reset, una cuenta B que ya tenía la
  entitlement y entra tras el sign-out de A (sin ella) heredaría la baseline `false` de A y se
  activaría por este camino (en un login, activar es cosa de § "Al iniciar sesión").

Activar Cloud pausa GitHub Sync (exclusión mutua) y el desbloqueo de claves sigue el flujo normal de
`runCloudSyncCycle`. Si las notas en disco son de **otra** cuenta, la activación pasa por la puerta de
origen y el ciclo no sube ni baja nada hasta que el usuario elige (`.agents/context/sync/origin.md`
§ "Puerta de NoteFlow Cloud").

### Al confirmar la pérdida

Cuando una observación **fresca** (`entitlementsKnown && !account.areEntitlementsFromCache()`) dice
que falta `cloud` y Cloud está encendido, se apaga con `disableCloud` de `applyAccountTransition`,
**sin** `resetKeys` (misma cuenta): el journal, `cloud-sync-state.json`, `lastSync` y `pullSeq` se
conservan para drenar lo pendiente al reactivar. Libera la exclusión mutua y GitHub Sync se reanuda
si estaba conectado.

Es una comprobación de **estado**, no de flanco: cubre la caducidad dentro del proceso y la ocurrida
con la app cerrada, y es idempotente. **Entitlements desconocidas o de la cache nunca apagan nada:**
`account.ts` nunca convierte un fetch fallido en "sin entitlements". La baseline queda en `false`, así
que volver a suscribirse en el mismo proceso reactiva por § "Al comprar con la sesión iniciada".
Encender exige la entitlement `true` y apagar `false` en la misma observación, así que los planes de
sign-in/sign-out y de entitlements nunca chocan.
