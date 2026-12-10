# NoteFlow Cloud: cerrar sesión, ajustes e historial de versiones

- [Cerrar sesión (sign-out) — implementado](#cerrar-sesión-sign-out--implementado)
- [Settings UI (tramo 4 — implementado)](#settings-ui-tramo-4--implementado)
- [Historial de versiones (migraciones 0016 + 0017) — implementado](#historial-de-versiones-migraciones-0016--0017--implementado)

## Cerrar sesión (sign-out) — implementado

**Principio: sin sesión, la app vuelve a su estado gratuito/local.** Lo de pago se presenta como
oferta, no como posesión rota — pero **no se destruye ni configuración ni datos**. La decisión
(qué apagar/activar dados el status previo, el nuevo y el registro) es una **función pura**,
`electron/accountTransition.ts` (`planAccountTransition`, testeada en
`tests/electron/accountTransition.test.ts`); `main.ts` la ejecuta en **cada**
`account:status-changed` (`handleAccountStatusChanged` → `applyAccountTransition`) y aplica el plan.

- **En la transición real `signedIn` true→false** (sign-out explícito **y** refresh token revocado,
  que ya hace `clearSession()` + `notifyStatusChanged()`):
  - **Cloud:** `disableCloudSync()` (`enabled = false`, conserva `lastSync`/`pullSeq`/journal, ligados
    a `cloudSync.userId`: si luego entra otra cuenta se reinician, ver "Dueño de la cuenta") →
    libera la exclusión mutua y GitHub Sync se reanuda solo si estaba conectado.
  - **Claves:** `resetCloudKeysSession()` (`cloudKeys.ts`) — **borra toda la sesión de claves**: la
    DEK de memoria + la cache `settings.cloudSync.encryptedDek` **y** el estado aprendido
    (`remoteKeysKnown` y `keysMode`, incluido el `keysMode` **persistido**). Cerrar sesión significa
    "esta máquina ya no puede descifrar mis notas". Los tres son **estado de la cuenta que se va**, no
    del dispositivo: heredarlos envenena a la siguiente cuenta que entre en esa máquina — con la DEK
    (`autoUnlockManaged` corta en `if (dek) return false`) leería notas ajenas; con `keysMode='e2ee'`
    heredado, una cuenta managed quedaría **atascada para siempre** en un formulario de passphrase
    (`doAutoUnlockManaged` corta en `keysMode === 'e2ee'` y `unlockCloudKeys` responde "this account
    uses standard encryption") **y reiniciar no lo cura** porque está en disco; con
    `remoteKeysKnown === false` heredado vería el formulario de setup y se comería un 409. Todo se
    re-aprende en el primer auto-unlock de la cuenta nueva.
  - **IA:** si el activo era `noteflow`, vuelve al proveedor BYO/local (ver `.agents/context/monetization/managed-ai.md` § 3, "Al cerrar sesión").
  - **Memoria de restauración:** `settings.json` → `accountRestore` =
    `{identity: <email de la sesión que se cierra>, cloudEnabled, aiManaged}`. **Nunca** tokens ni
    secretos: un email y dos booleanos (`parseAccountRestore` lo valida al leerlo).
- **Al iniciar sesión — se activa lo pagado:** en la transición real `signedIn` false→true **dentro
  del proceso** (`verifyOtp`; una sesión restaurada del disco al arrancar NO cuenta, porque
  `lastAccountSnapshot` se siembra con ella), el registro efectivo pasa a ser
  `{identity: <email nuevo>, cloudEnabled: true, aiManaged: true}` — **sustituye** cualquier registro
  previo, sea de la misma cuenta (aunque al cerrar sesión tuviera todo apagado: un login es el momento
  de encender lo pagado) o de otra (que nunca se filtra a esta). Así se cubren el **primer login** y el
  **dispositivo nuevo**, no solo la vuelta de la misma identidad. Se activa cada mitad **condicionada
  a la entitlement viva** y solo si no está ya activa (`entitlements.cloud` → `enableCloudSync()`;
  `entitlements.ai` → `aiLlm.active = 'noteflow'`), y el registro se **consume**. Sin identidad
  (email vacío) no se hace nada y se borra cualquier registro viejo. ⚠️ Las entitlements llegan
  **asíncronas** (`initAccount` difiere el refresh 5 s; `verifyOtp` las trae al vuelo pero es
  best-effort), así que si en el login aún no se conocen el registro **se persiste** y se **evalúa en
  cada cambio de status** mientras la identidad coincida (también con la sesión ya estable, p. ej.
  tras un reinicio), consumiéndose solo cuando ya se conocen (`AccountStatus.entitlementsKnown`) —
  evaluar contra el placeholder `NO_ENTITLEMENTS` lo tiraría a la basura. Un registro de **otra**
  identidad encontrado con la sesión estable se borra sin aplicar nada. Sin entitlement, no se activa
  nada: la feature simplemente se ofrece. (El registro que escribe el sign-out sigue existiendo —
  documenta qué tenía la sesión que se fue — pero el siguiente login lo sustituye.)
  - **El pull inicial NO se lanza desde la activación:** en ese instante la DEK es normalmente `null`
    (el sign-out la soltó; un primer login nunca la tuvo), así que un `pullNotes()` inmediato solo
    dejaría `syncError = "Cloud keys are locked"`. Se habilita + `startCloudAutoSync()` y se dispara
    `runCloudSyncCycle()`, que hace el orden correcto: auto-unlock managed → pull → drenar journal (e2ee
    → formulario de passphrase; sin claves → setup en la tarjeta Cloud). Activar Cloud pausa GitHub
    Sync (exclusión mutua).
  - **Corte anti-sorpresa (`clearRestoreSurface`):** una acción **explícita** del usuario logueado
    sobre una de las dos superficies gana sobre el registro pendiente y borra **esa mitad** (IPC
    `cloud:enable` / `cloud:disable` → mitad Cloud; `ai:llm-set-config` con `active` → mitad IA). Sin
    este corte, un usuario que entra con el fetch de entitlements caído (el de `verifyOtp` es
    best-effort y, hasta que uno funcione, siguen desconocidas), decide dejar Cloud apagado, y ve cómo
    un `refreshEntitlements` posterior (o el diferido de 5 s del siguiente arranque) se lo enciende
    por detrás. Por mitades y no todo-o-nada: tocar el asistente no debe tirar la activación de Cloud
    que sigue esperando a que lleguen las entitlements.
  - **Comprar con la sesión ya iniciada** es el otro momento de auto-activación (baseline por
    identidad, `stepEntitlementBaseline`) — ver `.agents/context/monetization/managed-ai.md` § 3 "Auto-activación al suscribirse / al iniciar
    sesión". No choca con este: en el login la baseline solo se fija (cambio de identidad), y cada
    camino omite lo que ya está activo.
- **Perder la suscripción con la sesión iniciada** apaga la superficie por el mismo camino que el
  sign-out (`disableCloud` / vuelta a BYO), pero **sin** `resetKeys` ni registro `accountRestore` (la
  cuenta no cambia): solo cuando un fetch **fresco** confirma la pérdida — ver `.agents/context/monetization/managed-ai.md` § 3 "Auto-activación…"
  punto 3 (`planEntitlementSurfaces`).
- **Sesión bloqueada ≠ sign-out:** `status.sessionLocked` (llavero del sistema bloqueado, ver `.agents/context/monetization/account.md` § 2)
  mantiene `signedIn` e identidad, así que ni `planAccountTransition` ni la baseline de auto-activación
  lo ven como un cierre de sesión — no se apaga Cloud ni se suelta la DEK ni se vuelve a BYO.
- **UI:** la vista general de Cloud (`CloudPanel.tsx` → `SyncOverview`) solo se pinta con sesión
  (sin sesión el panel es el detalle del plan aunque `enabled` siguiera a true) — con lo anterior ese
  caso ya no debería darse, pero la UI no puede mentir. No hizo falta copy nuevo: el
  "sin sesión" lo cubren el detalle del plan con su inicio de sesión inline (`PlanDetail`, en Cloud y
  en NoteFlow AI) y la línea de estado "Chat not set up" de `LlmConfigView`.

## Settings UI (tramo 4 — implementado)
- **Ubicación:** la página **Settings → Sync** (`SyncPanel.tsx`). La vista (`'overview' | 'cloud' |
  'github' | 'choose'`) se resuelve **una vez** cuando llegan ambos status; después solo cambia por un
  clic del usuario, salvo dos transiciones derivadas en el render (`effective`): un detalle cuyo backend
  queda en uso (Cloud activado desde su detalle, GitHub conectado desde su setup) **pasa a ser** la vista
  general, y una vista general sin nada en uso (apagado desde fuera, p. ej. al cerrar sesión) cae en la
  elección:
  - **Nada en uso** (Cloud no activado y GitHub no conectado) → **elección** (`SyncChooser`): línea de
    estado "Only on this device", y NoteFlow Cloud y GitHub Sync como **dos cards iguales** (para quién
    es, 3 viñetas, etiqueta de precio discreta — Cloud con `useOfferTag`, GitHub "Free" — y su botón
    "See NoteFlow Cloud" / "Connect with GitHub"); **ninguna preseleccionada** (antes caía en Cloud,
    o sea en el paywall). Debajo, sin sesión, "Already have NoteFlow Cloud? Sign in" (lleva al detalle
    de Cloud, que tiene el inicio de sesión). Al elegir, el panel del backend con un enlace "← Sync
    options".
  - **Un backend en uso** → su **vista general** (rediseño 2026-11; ya no hay selector de dos
    tarjetas: cambiar de backend casi nunca se hace). Shell común `SyncOverview.tsx`, que rellenan
    `CloudPanel` (Cloud `enabled`, tiene prioridad) o `GitHubOverview` (`GitHubSync.tsx`), de arriba
    abajo:
    1. **Tarjeta de estado** (`bg-surface-0`): icono del proveedor (Cloud tintado con accent), nombre
       + `StatusBadge` con el estado real (`getSyncDisplayState` de `src/lib/syncStatus.ts` — el mismo
       del botón de la titlebar —, salvo Cloud sin claves → "Setup needed"; lógica en
       `src/lib/syncOverview.ts`), una línea de datos (Cloud: última sync relativa · Realtime
       conectado/desconectado · cambios pendientes; GitHub: `owner/repo` ↗ · cada N min (intervalo
       real del autosync) · última sync) y **Sync now** (botón primario `PRIMARY_BUTTON`; Cloud →
       `cloudPull`, deshabilitado sin claves desbloqueadas; GitHub → `pullNotes`). El status vivo lo
       da el hook `src/components/useActiveSyncStatus.ts` (compartido con `TitleBar`), re-leído cada
       30 s (Realtime no emite evento).
    2. Debajo, el **mapa de sync** (`SyncMap.tsx`), **solo informativo** (divs, `role="img"` +
       `aria-label` que cuenta el mismo estado en palabras): Este equipo (SO real vía
       `window.noteflow.platform`) —[🔒 cifrado / cada N min]— proveedor (borde accent + halo) — Otros
       dispositivos (Cloud: "en tiempo real" o el intervalo si Realtime está caído) y, con un conector
       en L, el CLI. Debajo de Este equipo, discontinuo: GitHub "en pausa · espejo manual" (solo con
       Cloud activo y GitHub conectado) o NoteFlow Cloud "no activo" (con GitHub activo). Conectores
       accent si el proveedor sincroniza; discontinuos si está bloqueado / sin claves / con error / CLI
       sin conectar (`syncMapModel`, testeado). Responsive: rejilla de 5 columnas en `fr` con las
       proporciones del diseño; los nodos truncan su texto si el panel es estrecho.
    3. Avisos justo bajo la tarjeta. Primero, si la **elección de origen** del backend activo está
       pendiente (las notas vienen de otro repo/cuenta — `sync.md` "Origen del dir de notas"): la
       insignia de la tarjeta dice "Action needed" (estado `choice`), "Sync now" queda deshabilitado, el
       mapa pinta los enlaces discontinuos y sale el aviso ámbar con "Choose…" (`OriginPendingNotice`,
       reabre el `OriginChoiceDialog` de la titlebar). Después, los del proveedor: error, resultado del
       pull y, en Cloud, el bloque de claves (onboarding sin claves, "Unlocking…" en managed,
       formulario de desbloqueo e2ee).
    4. **"Security and data"** (Cloud) / **"Repository and data"** (GitHub): lista de filas
       (`SettingsListSection` + `SettingsRow` de `ui.tsx`). Cloud: cifrado estándar/privado (con
       "Switch to private/standard mode" y Lock en e2ee — los formularios de cambio de modo se despliegan
       en la propia fila), "Version history" (badge "Included") y la fila del CLI. GitHub: "Your
       repository" (no dice "privado": NoteFlow lo crea privado si no existía, pero uno existente
       conserva su visibilidad) → Open on GitHub, "History in Git" → `…/commits`, y la fila del CLI.
       En ambos, justo antes de la fila del CLI, la fila **"Local copies"** → "Open local copies"
       (`LocalCopiesRow`) cuando existe alguna copia de "Use only the notes from …"; y la fila del CLI
       deshabilita "Connect the CLI too" (con la explicación debajo) mientras la elección de origen está
       pendiente.
    5. **"Other providers"**: con Cloud activo y GitHub conectado, la fila GitHub Sync "Paused"
       (`GitHubPausedRow`: Mirror to GitHub con su ConfirmModal + Disconnect); con Cloud activo sin
       GitHub, la fila GitHub Sync "Not connected" (`GitHubNotConnectedRow`) → "View GitHub Sync" abre
       el detalle de GitHub **sin apagar Cloud**, en modo solo informativo (`GitHubSetup` con
       `cloudEnabled`: audiencia + puntos de la tarjeta del selector y el aviso "NoteFlow Cloud is in
       use — turn it off first, deletes nothing"; **sin** formulario ni botón de conectar, porque
       conectar GitHub con Cloud activo hace el pull inicial de `initiateDeviceFlow`, ver `sync.md`).
       Si Cloud se apaga desde fuera estando ahí, la vista pasa en vivo al setup normal. Qué fila sale
       lo decide `otherProviderRow` (`src/lib/syncOverview.ts`, testeado). Con GitHub activo,
       NoteFlow Cloud "Inactive" → "See NoteFlow Cloud" abre el detalle de Cloud (plan / inicio de
       sesión / Enable). Ambos detalles llevan "← Sync options" de vuelta a la vista general.
    6. **Pie** (`mt-auto`): texto de que apagarlo no borra nada (verificado: `disableCloudSync` solo
       pone `enabled = false`; `disconnectGitHub` solo borra la config local, ni notas ni repo) y el
       botón destructivo "Turn off NoteFlow Cloud" / "Disconnect GitHub" (sin confirmación, como antes).
       Al apagar Cloud se queda en su detalle (para reactivarlo); al desconectar GitHub, en su setup.
  - `SettingsIntent { offer: 'cloud' | 'bundle' }` (filas de Ajustes → Cuenta) abre directamente el
    detalle de Cloud (con el Bundle elegido para `'bundle'`) si Cloud no está activo.
  `CloudPanel` decide su layout por su propio status: `enabled` → vista general; si no → el detalle.
  Textos vía i18n `t.settings.cloud.*` + `t.settings.sync.*` (`localOnly`, `chooseIntro`,
  `choiceCloud`/`choiceGithub`, `haveCloud`, `backToOptions`, `githubTitle`,
  `badgePaused`/`badgeInactive`, y el grupo `overview.*` de la vista general).
- **El panel renderiza según `keysState` + cuenta:** sin sesión → el detalle del plan (`PlanDetail`,
  con el inicio de sesión inline en la caja); `no-keys` **sin entitlement `cloud`** → el mismo detalle
  (ver "Gating" abajo), sin onboarding;
  `no-keys` **con entitlement** → onboarding de elección de modo (dos cards, Estándar/managed
  preseleccionada) → botón directo `cloudSetupManaged`, o formulario de passphrase (input +
  confirmación, mínimo 8 chars) → `cloudSetup` → el **recovery code se muestra UNA vez** en un
  bloque ámbar que oculta el resto del panel hasta pulsar "I have saved my recovery code" (vive solo
  en estado local del componente, con botón Copy y aviso rojo de irrecuperabilidad); `locked` → un
  único input acepta passphrase O recovery (el backend distingue) → `cloudUnlock`; `unlocked` y
  activo → la vista general (arriba): `syncError` (rojo) bajo la tarjeta, cambios pendientes en su
  línea de datos (con ellos el resultado del pull no dice "Already up to date"; el panel re-lee el
  status también en cada `sync:push-state` idle, porque un push fallido no emite
  `cloud:status-changed`), Sync now (`cloudPull` → ciclo completo pull + drain, resultado tipo
  GitHub), Lock en la fila de cifrado y Turn off en el pie; `unlocked` sin activar → el detalle:
  "Sync disabled" + badge de modo, Enable (o el gate) y Lock.
- **Gating (decisión):** en la UI se gatean por entitlement `cloud` **el setup/onboarding** (estado
  `no-keys`) y **Enable sync** (estado `unlocked` + disabled). En ambos casos se muestra el MISMO
  bloque (constante `subscriptionGate` de `CloudPanel.tsx`, para que no se separen): el
  `PlanDetail` de Cloud (el Bundle como línea si falta también la entitlement `ai`; el cambio a Bundle
  si ya paga AI y es mejorable), precedido en el estado `unlocked` del mensaje "requires
  subscription"; un plan sin URL en `LEMONSQUEEZY_CHECKOUT_URLS` se queda en "Coming soon". El estado
  sin sesión del panel muestra ese mismo detalle. El setup se gatea porque **crear claves para una nube
  que no se puede activar no tiene sentido**, y no compromete la recuperación de datos: quien no
  tiene claves tampoco tiene nada subido. **Unlock/Sync now/Disable/Lock NO se gatean en la UI** (RLS
  solo bloquea escrituras), y los switches de modo managed↔e2ee tampoco. Pero **Sync now solo se
  renderiza con `status.enabled`**, y desde 2026-11 main **desactiva Cloud solo** en cuanto confirma
  (fetch fresco) que falta la entitlement `cloud` (`.agents/context/monetization/managed-ai.md` § 3, "Auto-activación…" punto 3): un caducado
  pierde el pull manual de la nube y no puede reactivar (Enable está gateado) hasta volver a
  suscribirse. Sus notas siguen en local (local-first) y el journal pendiente se conserva; lo único
  que no puede hacer es bajar cambios de otros dispositivos que no hubiera recibido antes. Con entitlements **desconocidas** (`!entitlementsKnown`) `subscriptionGate` es
  `PlanUnknownNotice` y ni el onboarding ni **Enable** se ofrecen (estado neutro: ni paywall ni
  activar a ciegas); la condición es `hasKnownEntitlement(account, 'cloud')`. Ojo: este gating es
  **solo de la UI del renderer** — los
  IPC `cloud:setup*` y la Edge Function `cloud-keys` siguen sin gate por entitlement (espejo de la
  RLS de `user_keys`). El IPC `account:open-checkout` acepta `'ai' | 'cloud' | 'bundle'` y
  `AccountStatus` expone `aiCheckoutConfigured` / `cloudCheckoutConfigured` /
  `bundleCheckoutConfigured`.
- **Exclusión mutua (visual):** la vista general la comunica (solo un backend activo; con Cloud
  activo GitHub es la fila "Paused" de "Other providers" — "owner/repo · settings kept" — y el nodo
  discontinuo del mapa, o la fila "Not connected" que solo lleva a su detalle informativo; con GitHub activo, Cloud sale "Inactive" con "Turning it on pauses GitHub
  Sync"). A la inversa, en el detalle de Cloud con GitHub conectado, Cloud desbloqueado pero no
  habilitado **y entitlement `cloud`** (o sea, justo cuando activar Cloud está al alcance), aviso de
  que activar Cloud pausará GitHub. El routing real sigue siendo `syncProvider.ts` — la UI solo lo
  comunica.
- Al abrir el panel de Cloud se llama `cloudRefreshKeysMode()` (detecta un cambio de modo hecho en
  otro dispositivo). Con Cloud activo, GitHub **no ofrece "Sincronizar ahora"** (su fila solo tiene
  "Espejar en GitHub" + "Desconectar").
- **Reactividad:** `CloudPanel` se suscribe a `onCloudStatusChanged` + `onAccountStatusChanged`;
  `SyncPanel` a `onCloudStatusChanged` (qué vista general toca); la tarjeta de estado, al status
  unificado vía `useActiveSyncStatus`. El estado *connected* de GitHub lo suben al padre por callback
  `GitHubSetup` (al conectar) y `useGitHubSync` (al desconectar, desde la vista general o la fila
  "Paused"): `sync:status-changed` solo se emite para el initial pull (`githubSync.onStatusChanged`)
  y en `sync:disconnect`, no al conectar.

## Historial de versiones (migraciones 0016 + 0017) — implementado

Cada fichero sincronizado con Cloud (en la práctica, cada **sección** de una nota y su `note.md`)
guarda versiones anteriores que el usuario puede ver, comparar con la actual y restaurar. Es la
ventaja de Cloud frente al GitHub Sync gratuito en este terreno: historial **por sección, dentro de la
app y restaurable**, frente a los commits en bruto del repo de GitHub.

**Modelo de datos** (`public.file_versions`, 0016):
```
file_versions(id identity PK, user_id → auth.users on delete cascade, path_key, path_ct,
              content_ct, key_ct, updated_at, seq, size, reason, created_at)
+ índice único (user_id, path_key, seq)   -- 0017; sustituye al (user_id, path_key, seq desc) de la 0016
+ índice (created_at)                     -- purga por retención
```
- `path_ct`, `content_ct`, `key_ct`: **copia literal** de la fila de `files` sustituida (mismos blobs
  cifrados; el servidor no descifra nada, también con e2ee). El cliente las descifra igual que una
  fila de `files` y comprueba que el `path_key` de la fila es el del fichero.
- `updated_at` = hora de EDICIÓN de ese contenido (la de la fila sustituida); `created_at` = cuándo
  se sustituyó (la usan la ventana de 10 min y la retención); `seq` = la `seq` (0008) de la fila
  sustituida, orden fiable de versiones; `size` = `octet_length(content_ct)` (el cliente estima los
  bytes de texto a partir de él).
- `reason`: `edit` · `delete` · `shrink` · `manual` (0017).
- **Fuera de Realtime** (no está en la publicación de la 0006): se lee bajo demanda.

**Reglas de captura** — trigger `files_capture_version` (`AFTER UPDATE … FOR EACH ROW`, `security
definer`, `search_path = ''`), con la condición `old.deleted = false and old.content_ct <> '' and
old.content_ct is distinct from new.content_ct`:
- `edit`: edición normal, **como mucho una por fichero cada 10 min** (una ráfaga de autoguardados
  deja una sola versión: el contenido de antes de la ráfaga).
- `delete`: **siempre** antes de un tombstone (`deleted = true`), ignorando la ventana.
- `shrink`: **siempre** antes de una reducción grande (contenido nuevo < la mitad **y** ≥ 1 KiB
  menos): vaciados y recortes accidentales. Las reducciones pequeñas cuentan como `edit`.
- `manual`: la RPC `cloud_snapshot_file` (abajo).
- No generan versión: un INSERT sin conflicto (fichero nuevo), resucitar un tombstone (no hay
  contenido que guardar), los cambios que no tocan `content_ct` ni los DELETE físicos.
- Serialización: cuando corre el trigger ya está tomado el advisory lock por usuario de la 0008, así
  que la ventana y la poda no tienen carreras ni deadlocks nuevos.

**Límites** (por fichero = `(user_id, path_key)`): **30 días** de retención, **100 versiones** y
**20 MB** (suma de `size`); se podan las más antiguas y la más reciente se conserva siempre, aunque
ella sola pase de 20 MB. La retención vive en `public.file_versions_retention()` (la usan la RLS y la
purga, así no pueden divergir); 100 / 20 MB en `public.file_versions_prune(uuid, text)` (0017, la
comparten trigger y RPC); 10 min y 1 KiB en el `declare` de `files_capture_version()`. Cambiar un
límite = migración nueva con `create or replace function` (runbook en `supabase/README.md` § 7.1).

**Acceso, retención y purga:** RLS de **solo lectura**: una única política `select` para
`authenticated` con `auth.uid() = user_id and created_at > now() - file_versions_retention()`; sin
políticas ni grants de escritura (solo escriben el trigger, la RPC, la purga y las cascadas). La
retención la aplica la RLS **al leer**; el borrado físico es `public.purge_file_versions()` (service
role, devuelve cuántas borró), que **la migración no programa**: ⚠️ **a 2026-11-15 sigue sin
programar** (`pg_cron`, runbook, apartado 7.1, paso 4). Mientras tanto lo caducado no se ve pero ocupa
espacio. `delete-account` borra `file_versions` justo después de `files` (y la cascada desde
`auth.users` también).

**Captura antes de restaurar: RPC `cloud_snapshot_file(p_path_key)` (0017).** Restaurar es, para
el servidor, una edición normal: dentro de la ventana de 10 min el trigger no guardaría el texto que
la restauración sustituye. Los clientes llaman antes a `POST /rest/v1/rpc/cloud_snapshot_file`
`{"p_path_key": …}`, que copia la fila **viva** del propio usuario a `file_versions` con `reason =
'manual'` y aplica la poda. Devuelve `true` (también si esa `seq` ya estaba guardada: es idempotente
por el índice único y el `on conflict do nothing`, que también usa el trigger) o `false` (no existe
o es un tombstone). Es `security definer`: comprueba a mano `auth.uid()` y la misma entitlement que
el insert de `files` (`cloud`/`bundle` `active`; si no, 42501 → 403) y toma el mismo advisory lock.
EXECUTE solo para `authenticated`. Contra un servidor sin la 0017 → 404 `PGRST202`.

**Por qué se captura en el servidor** (y no con inserts desde el cliente, como preveía el diseño
inicial): vale para **todos** los clientes —escritorio, CLI, móvil y versiones antiguas— sin que
hagan nada, no depende de que un dispositivo conserve la copia y un cliente no se la puede saltar.
Coste: como mucho una escritura extra cada 10 min por fichero (más los `delete`/`shrink`).

**Clientes:**
- **Escritorio** (proceso main, `electron/cloudVersions.ts` + lógica pura en
  `electron/cloudVersionsLogic.ts`; IPC `cloud:versions-list` / `cloud:versions-get` /
  `cloud:versions-snapshot`, ver `architecture.md`): lista (máx. 200, `seq desc`), descifra una
  versión y, antes de capturar, sube lo pendiente de ese fichero con
  `cloudSync.flushPathForSnapshot` (ver `sync.md`). Leer no exige `cloudSync.enabled`; capturar, sí.
  Panel en `src/components/VersionHistory/` (lógica pura en `src/lib/versionHistory.ts`;
  restauración en `src/lib/sectionRestore.ts`, ver `patterns.md`). UX en la skill `noteflow-features`.
  Cada versión muestra **las dos horas**, `editedAt → savedAt` (`versionTimeRange`): solo `editedAt`
  confundía, porque la versión creada al editar a las 16:13 lleva la hora en que se escribió el texto
  **anterior** (p. ej. 11:25). La agrupación por días y el nombre de "Restore as new section" siguen
  usando `editedAt`.
- **CLI** (v2.13.0): `noteflow history <título> [sección] [--show n | --restore n [--force]
  [--dry-run]] [--json]` (ver `.agents/context/cli/core.md` § CLI). Si no consigue capturar antes, no restaura salvo
  con `--force`.
- **Móvil:** el servidor ya captura sus ediciones; la app móvil aún **no** muestra el historial.

**Alcance v1 y lo que queda fuera:** solo notas normales sincronizadas con Cloud, desde la ventana
principal. Sin historial en la app ni en el CLI: notas con contraseña (se sincronizan y el servidor
guarda sus versiones, pero ningún cliente las expone), `localOnly` (no se suben), notas vinculadas
(fuera del dir de notas) y ventanas sticky. El historial va atado al relPath: **renombrar la nota
(su carpeta) deja de mostrar el historial anterior**. Tampoco hay restaurar por id en el CLI (los
índices se desplazan si llega una versión nueva), historial de notas enteras borradas, diffs en el
servidor (con e2ee no podría haberlos) ni UI en el móvil.

**Despliegue:** 0016 y 0017 **aplicadas en producción el 2026-11-15** (en ese orden, antes de
publicar ningún cliente que las use) y `delete-account` redesplegada (versión 4, borra
`file_versions`); probado de punta a punta contra el servidor real. Pendiente del operador:
programar la purga con `pg_cron`. La política de privacidad (`/privacy`) ya recoge la retención de
30 días.
