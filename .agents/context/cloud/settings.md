# NoteFlow Cloud: cerrar sesión y Ajustes → Sync

- [Cerrar sesión](#cerrar-sesión)
- [Al iniciar sesión](#al-iniciar-sesión)
- [Ajustes → Sync (Settings UI)](#ajustes--sync-settings-ui)
- [Gating por entitlement](#gating-por-entitlement)

El historial de versiones está en `.agents/context/cloud/versions.md`.

## Cerrar sesión

**Sin sesión, la app vuelve a su estado gratuito y local**, sin destruir configuración ni datos: lo de pago
se ofrece, no aparece como algo roto. La decisión es pura, `planAccountTransition` en
`electron/accountTransition.ts` (tests en `tests/electron/accountTransition.test.ts`); `main.ts` la aplica en
cada `account:status-changed` (`handleAccountStatusChanged` → `applyAccountTransition`).

En la transición real `signedIn` true → false (sign-out explícito y también refresh token revocado):

- **Cloud:** `disableCloudSync()` (`enabled = false`; conserva el estado ligado a `cloudSync.userId`,
  `.agents/context/cloud/engine.md` § "Dueño de la cuenta"). Libera la exclusión mutua y GitHub Sync se
  reanuda si estaba conectado.
- **Claves:** `resetCloudKeysSession()` borra **toda** la sesión de claves: la DEK en memoria, la cache
  `settings.cloudSync.encryptedDek` y el estado aprendido (`remoteKeysKnown` y `keysMode`, también el
  persistido). Son estado de la cuenta que se va, no del dispositivo, y heredarlos envenena a la siguiente
  cuenta de esa máquina: con la DEK leería notas ajenas (`autoUnlockManaged` sale si ya hay DEK); con
  `keysMode='e2ee'` una cuenta managed quedaría atascada para siempre en un formulario de passphrase, y
  reiniciar no lo cura porque está en disco; con `remoteKeysKnown === false` vería el setup y se comería un
  409. Todo se re-aprende en el primer auto-unlock de la cuenta nueva.
- **IA:** si el proveedor activo era `noteflow`, vuelve al BYO/local
  (`.agents/context/monetization/managed-ai.md` § "Al cerrar sesión, el asistente vuelve a BYO").
- **Memoria de restauración:** `settings.json` → `accountRestore = {identity, cloudEnabled, aiManaged}`
  (email de la sesión que se cierra y dos booleanos; nunca tokens ni secretos, `parseAccountRestore` lo valida).

**Sesión bloqueada ≠ sign-out:** `status.sessionLocked` (llavero del sistema bloqueado) mantiene `signedIn` e
identidad, así que no se apaga Cloud, ni se suelta la DEK, ni se vuelve a BYO.

**Perder la suscripción con la sesión iniciada** apaga Cloud por el mismo camino, pero sin borrar las claves ni
escribir `accountRestore` (la cuenta no cambia), y solo cuando un fetch **fresco** confirma la pérdida
(`planEntitlementSurfaces`; `.agents/context/monetization/plans.md` § "Al confirmar la pérdida").

## Al iniciar sesión

- En la transición real `signedIn` false → true **dentro del proceso** (`verifyOtp`; una sesión restaurada del
  disco al arrancar no cuenta, porque `lastAccountSnapshot` se siembra con ella) el registro pasa a ser
  `{identity: <email nuevo>, cloudEnabled: true, aiManaged: true}` y **sustituye** a cualquier registro previo,
  de esta cuenta o de otra (que nunca se filtra a esta). Un login es el momento de encender lo pagado: cubre el
  primer login y el dispositivo nuevo.
- Cada mitad se activa **condicionada a la entitlement viva** y solo si no está ya activa
  (`entitlements.cloud` → `enableCloudSync()`; `entitlements.ai` → `aiLlm.active = 'noteflow'`), y el registro
  se consume. Sin identidad no se hace nada y se borra el registro viejo. Sin entitlement, la función solo se
  ofrece.
- Trampa: las entitlements llegan **asíncronas** (`initAccount` difiere el refresh 5 s; las de `verifyOtp` son
  best-effort). Si aún no se conocen, el registro se persiste y se evalúa en cada cambio de status mientras la
  identidad coincida, y se consume solo con `AccountStatus.entitlementsKnown`: evaluarlo contra el placeholder
  `NO_ENTITLEMENTS` lo tiraría. Un registro de otra identidad encontrado con la sesión estable se borra sin
  aplicar nada.
- **El pull inicial no se lanza desde la activación:** en ese instante la DEK suele ser `null` y un
  `pullNotes()` solo dejaría «Cloud keys are locked». Se habilita, `startCloudAutoSync()` y
  `runCloudSyncCycle()`, que hace auto-unlock → pull → drain (e2ee → formulario de passphrase; sin claves →
  setup en la tarjeta).
- **Corte anti-sorpresa** (`clearRestoreSurface`): una acción explícita del usuario sobre una superficie borra
  **esa mitad** del registro pendiente (`cloud:enable`/`cloud:disable` → Cloud; `ai:llm-set-config` con
  `active` → IA). Si no, quien entra con el fetch de entitlements caído y decide dejar Cloud apagado lo vería
  encenderse por detrás con un refresh posterior. Por mitades: tocar el asistente no debe tirar la activación
  de Cloud que aún espera sus entitlements.
- Comprar con la sesión ya iniciada es el otro momento de auto-activación (baseline por identidad,
  `stepEntitlementBaseline`, en `.agents/context/monetization/plans.md` § "Al comprar con la sesión iniciada"). No choca: en el login la
  baseline solo se fija, y cada camino omite lo que ya está activo.

## Ajustes → Sync (Settings UI)

Página `SyncPanel.tsx`; vista general común `SyncOverview.tsx`, que rellenan `CloudPanel` y `GitHubOverview`.
UX en la skill `noteflow-features`.

- **Qué vista:** se resuelve una vez cuando llegan los dos status y después solo cambia por un clic, salvo dos
  transiciones derivadas: un detalle cuyo backend pasa a estar en uso se convierte en la vista general, y una
  vista general sin nada en uso (apagado desde fuera, p. ej. al cerrar sesión) cae en la elección.
- **Nada en uso → elección** con Cloud y GitHub como dos tarjetas iguales y **ninguna preseleccionada**
  (preseleccionar Cloud era llevar al paywall).
- **La insignia de estado** usa `getSyncDisplayState` (`src/lib/syncStatus.ts`), el mismo que el botón de la
  titlebar, para que nunca digan cosas distintas; Cloud sin claves → «Setup needed» (`src/lib/syncOverview.ts`).
- **Reactividad (trampas):**
  - El tiempo real no emite evento: el status se relee cada 30 s.
  - Un push fallido no emite `cloud:status-changed`: el panel relee también en cada `sync:push-state` idle.
  - `sync:status-changed` de GitHub solo se emite en el pull inicial y en `sync:disconnect`, no al conectar: el
    estado *connected* lo suben al padre `GitHubSetup` (al conectar) y `useGitHubSync` (al desconectar) por
    callback.
  - Al abrir el panel de Cloud se llama `cloudRefreshKeysMode()` (`.agents/context/cloud/overview.md`
    § "Cambios de modo").
- **Claves en el panel:** `no-keys` con entitlement → onboarding con elección de modo (estándar
  preseleccionado); el recovery code se muestra una vez en un bloque que oculta el resto del panel hasta
  confirmar que se guardó, y vive solo en el estado local del componente. `locked` → un único campo acepta
  passphrase o recovery (el backend distingue). «Sync now» queda deshabilitado sin claves desbloqueadas y
  ejecuta el ciclo completo (`cloudPull` → pull + drain).
- **Exclusión mutua, solo comunicada:** con Cloud activo, GitHub sale «Paused» (Mirror to GitHub +
  Disconnect, sin «Sincronizar ahora») o «Not connected», y su detalle se abre **solo informativo, sin
  formulario de conectar**: conectar GitHub con Cloud activo haría el pull inicial de `initiateDeviceFlow`. Con
  GitHub activo, Cloud sale «Inactive» («Turning it on pauses GitHub Sync»). El enrutado real es
  `syncProvider.ts`; qué fila sale lo decide `otherProviderRow` (`src/lib/syncOverview.ts`).
- **Origen pendiente** (`.agents/context/sync/origin.md`): insignia «Action needed», «Sync now» deshabilitado,
  aviso con «Choose…» que reabre el diálogo de la titlebar, y «Connect the CLI too» deshabilitado.
- **Apagar no borra nada:** `disableCloudSync` solo pone `enabled = false`; `disconnectGitHub` solo borra la
  config local. El botón no pide confirmación.

## Gating por entitlement

- En la UI se gatean por la entitlement `cloud` **el setup** (estado `no-keys`) y **Enable sync** (`unlocked` sin
  activar). Los dos muestran el mismo bloque (`subscriptionGate` de `CloudPanel.tsx`, para que no se separen):
  el detalle del plan. Motivo del setup: crear claves para una nube que no se puede activar no tiene sentido, y
  no compromete la recuperación (quien no tiene claves no tiene nada subido).
- **Unlock, Sync now, Disable, Lock y los cambios de modo no se gatean** (la RLS solo bloquea escrituras). Pero
  main desactiva Cloud en cuanto confirma con un fetch fresco que falta `cloud`, y Sync now solo existe con
  `enabled`: un caducado conserva sus notas y su journal en local, pero no baja cambios nuevos ni puede
  reactivar hasta volver a suscribirse.
- Con entitlements **desconocidas** (`!entitlementsKnown`) se muestra `PlanUnknownNotice`: ni paywall ni activar
  a ciegas (`hasKnownEntitlement(account, 'cloud')`).
- El gating es **solo del renderer**: los IPC `cloud:setup*` y la Edge Function `cloud-keys` no lo tienen
  (espejo de la RLS de `user_keys`).
