# NoteFlow Cloud: modos, claves y modelo de datos

- [4. NoteFlow Cloud — nube de notas cifrada (managed | e2ee)](#4-noteflow-cloud--nube-de-notas-cifrada-managed--e2ee)
- [Modos de cifrado (managed | e2ee)](#modos-de-cifrado-managed--e2ee)
- [Jerarquía de claves (implementada en `electron/cloudCrypto.ts`)](#jerarquía-de-claves-implementada-en-electroncloudcryptots)
- [Modelo de datos (migraciones `0004_cloud.sql` + `0008_cloud_seq.sql`)](#modelo-de-datos-migraciones-0004_cloudsql--0008_cloud_seqsql)
- [Sesión de claves (`electron/cloudKeys.ts`, tramo 2 — implementada)](#sesión-de-claves-electroncloudkeysts-tramo-2--implementada)
- [Futuro (no-foco, solo dejar la puerta abierta)](#futuro-no-foco-solo-dejar-la-puerta-abierta)

## 4. NoteFlow Cloud — nube de notas cifrada (managed | e2ee)

**Decisión (2026-07, revisada): modelo Obsidian Sync — dos modos de cifrado a elegir.** El modo
**estándar "managed"** es el DEFAULT (cero secretos que guardar; el operador custodia la clave y
técnicamente podría leer las notas — se comunica con honestidad en la UI) y el modo **privado
"e2ee"** es opt-in (E2EE estricto con passphrase + recovery: el servidor solo ve ciphertext, ni
el operador puede leer). La decisión original "E2EE total" se relajó porque obligar a todo
usuario a custodiar una passphrase es hostil para el usuario medio; el E2EE queda como feature
diferencial de privacidad, no como peaje.

> **Estado: tramos 1, 2, 3 y 4 implementados + modo dual managed/e2ee.** Tramo 1 (fundación):
> migración `supabase/migrations/0004_cloud.sql` (`user_keys` + `files` + RLS) y
> `electron/cloudCrypto.ts` (capa criptográfica pura, testeada en
> `tests/electron/cloudCrypto.test.ts`). Tramo 2 (motor de sync): `electron/cloudKeys.ts`
> (sesión de claves), `electron/cloudSync.ts` + `electron/cloudSyncLogic.ts` (motor, lógica pura
> testeada en `tests/electron/cloudSync.test.ts`), interfaz `SyncProvider`
> (`electron/syncProvider.ts`) y los IPC `cloud:*`. Tramo 3 (Realtime): migración
> `0006_cloud_realtime.sql` + `electron/cloudRealtime.ts`/`cloudRealtimeLogic.ts` (ver
> "Tiempo real" abajo). Tramo 4 (UI): onboarding con elección de modo
> + panel en Settings → Sync + enforcement visual de la exclusión mutua con GitHub Sync (ver
> "Settings UI" abajo). Modo dual: migración `0005_cloud_managed.sql` + Edge Function
> `cloud-keys` + rama managed en `cloudKeys.ts` (ver "Modos de cifrado" abajo).
> **Migración 0006 aplicada al proyecto real (2026-07-12)** y smoke E2E verificado: edición
> local → push → evento `postgres_changes` → pull reactivo en segundos (vs. tick de 5 min).
> De paso se saneó el tracking remoto de migraciones (`supabase migration repair` de 0001-0005,
> que se habían aplicado por SQL Editor): a partir de ahora `supabase db push` funciona directo.
> **Cursor por `seq` (migración `0008_cloud_seq.sql`):** el pull incremental ya no usa
> `updated_at` como cursor sino un número de cambio asignado por el servidor (ver "Modelo de datos"
> y "Pull incremental" abajo) — **aplicada al proyecto real** (verificado 2026-10-25).
> ⚠️ **Orden de despliegue: aplicar la 0008 ANTES de publicar la versión de la app/CLI que la usa** — un cliente nuevo contra un servidor sin la columna recibe 400
> en el pull (error visible, sin pérdida de datos); la 0008 es aditiva y los clientes viejos siguen
> funcionando con ella.
> **Subidas condicionadas (migración `0011_cloud_conditional_upsert.sql`):** RPC
> `cloud_upsert_file` para las filas de nota (ver "Subidas condicionadas" abajo) — **aplicada al
> proyecto real** (verificado 2026-10-25). Solo depende de la 0004 y la 0008.
> ⚠️ Aplicarla **antes** de publicar el cliente que la usa; sin ella el cliente cae al upsert ciego de siempre (sin regresión,
> pero sin la protección).
> **Subida por versión base (migración `0014_cloud_base_seq_upsert.sql`):** RPC
> `cloud_upsert_file_v2` (condición por la `seq` base del fichero, ver "Fusión en tres vías" abajo) —
> **aplicada al proyecto real** (2026-11-03, `supabase db push`). Aditiva: no toca la 0011 (la siguen
> usando el CLI y los clientes anteriores). ⚠️ Aplicarla **antes** de publicar la app que la usa; sin
> ella la app cae a `cloud_upsert_file` (0011) el resto de la sesión — el pull sigue fusionando en tres
> vías, pero las subidas vuelven a decidirse por `updated_at`.
> **Historial de versiones (migraciones `0016_cloud_file_versions.sql` +
> `0017_cloud_file_versions_snapshot.sql`):** **aplicadas al proyecto real el 2026-11-15** y
> `delete-account` redesplegada (versión 4) — ver "Historial de versiones" abajo.
> La suscripción manual de pruebas de Cloud que hubo aquí ya no existe (comprobado 2026-10-19).
> ⚠️ La única fila `provider='manual'` es la **comp del operador**
> (`provider_ref='operator-comp'`, `expired` desde 2026-11-11, ver `.agents/context/monetization/managed-ai.md` § 3 "Cuenta del operador"):
> **no borrar** filas `manual` en bloque (se conserva para poder reactivarla).

## Modos de cifrado (managed | e2ee)

- **`managed` (estándar, DEFAULT):** la DEK se genera igual en el cliente, pero se deposita en
  el servidor envuelta por la **KEK del operador** (secret `CLOUD_MANAGED_KEK`, 32 bytes base64,
  solo conocida por la Edge Function `supabase/functions/cloud-keys`; lógica pura en `logic.ts`
  testeada en `tests/supabase/cloud-keys.test.ts`). El usuario no guarda NINGÚN secreto: con
  sesión iniciada el unlock es silencioso y automático. Trade-off honesto (copy de la UI): las
  notas van cifradas en tránsito y en reposo, pero NoteFlow **técnicamente podría** leerlas.
  - `POST cloud-keys/setup` `{dek}` → envuelve e inserta la fila `user_keys` con `mode='managed'`
    (409 si ya hay fila, mismo contrato que el setup e2ee). `POST cloud-keys/unlock` → devuelve
    `{dek}` al dueño de la sesión (404 sin fila; 409 si la fila es e2ee).
    `POST cloud-keys/downgrade` `{dek}` → cambio e2ee → managed (ver bullet de abajo): envuelve
    la DEK que envía el cliente con la KEK del operador y reescribe la fila (404 sin fila; 409
    `already_managed` si ya es managed). **Sin gating por entitlement** (las claves siempre se
    pueden crear/leer, espejo de la RLS de `user_keys`). Se despliega CON verify JWT (default).
  - **Auto-unlock** (`autoUnlockManaged`, single-flight, nunca lanza): se intenta en el boot,
    al pasar a signed-in, desde el tick del autosync y desde la UI (IPC `cloud:auto-unlock`,
    polling de 10 s del panel mientras esté `locked`+managed). **Requisito duro: un usuario
    managed con sesión iniciada jamás ve una pantalla de unlock** (offline → `locked` con
    reintento silencioso). Cache local de la DEK: con `safeStorage` si está disponible; si no,
    simplemente NO se cachea (managed puede re-pedir la DEK al servidor en cada boot).
- **`e2ee` (privado, opt-in):** el flujo original passphrase + recovery code (secciones
  siguientes). El servidor nunca ve la DEK; perder passphrase + recovery = datos irrecuperables.
- **Esquema (migración `0005_cloud_managed.sql`):** columnas de passphrase/recovery de
  `user_keys` pasan a NULLABLE + `mode text not null default 'e2ee'` (default e2ee para que las
  filas preexistentes queden correctas sin backfill) + `dek_managed_ct` (DEK envuelta por la KEK
  del operador, mismo formato de blob sellado) + CHECK `user_keys_mode_coherent` (managed exige
  `dek_managed_ct`; e2ee exige el juego completo passphrase+recovery). RLS sin cambios;
  `dek_managed_ct` lo escribe solo el service role **por convención** (un write directo del
  cliente es inocuo: no conoce la KEK del operador).
- **Upgrade managed → e2ee** (`upgradeCloudKeysToE2ee`, IPC `cloud:upgrade-e2ee`, botón
  "Switch to private mode" del panel): requiere `unlocked`; envuelve la DEK vigente con la nueva
  passphrase + recovery code nuevo y hace PATCH de la fila (`mode='e2ee'`, `dek_managed_ct=NULL`)
  — lo permite la RLS de ownership. La **DEK no cambia** (no se recifra el corpus): las notas ya
  subidas pudieron ser técnicamente accesibles durante el modo managed — se avisa en la UI, no se
  resuelve (rotar la DEK cambiaría todos los `path_key` HMAC → re-upload completo, fuera de
  alcance).
  El PATCH es **condicional** (`user_keys?user_id=eq.<uid>&mode=eq.managed&select=mode`,
  `Prefer: return=representation`): si actualiza 0 filas es que otro dispositivo ya pasó la cuenta a
  e2ee → se guarda `keysMode='e2ee'`, se descarta el recovery code generado (no envuelve nada) y se
  devuelve `errorCode:'already-e2ee'` (la UI lo traduce, `settings.cloud.upgradeAlreadyPrivate`; la
  sesión sigue unlocked porque la DEK no cambia). Evita que un dispositivo con modo obsoleto
  re-envuelva encima e invalide en silencio la passphrase y el recovery code del primero.
- **Refresco del modo** (`refreshKeysMode()`, IPC `cloud:refresh-keys-mode`): `GET
  user_keys?select=mode` best-effort (nunca lanza; sin fila = mismo modelo que el 404 de cloud-keys:
  no-keys + modo null); si cambia, `emitCloudStatusChanged()`. Lo llama el CloudPanel al montarse,
  porque un dispositivo unlocked nunca vuelve a preguntar (`autoUnlockManaged` sale pronto con DEK en
  memoria) y no se enteraría de un cambio de modo hecho en otro dispositivo.
- **Downgrade e2ee → managed** (`downgradeCloudKeysToManaged`, IPC `cloud:downgrade-managed`,
  botón "Switch to standard mode" del panel; decisión de producto 2026-07 — antes no existía
  para no debilitar el cifrado en silencio, ahora existe pero **explícito y confirmado, nunca
  silencioso**): requiere `unlocked` (el cliente envía su DEK vigente a
  `POST cloud-keys/downgrade`, misma confianza que el setup managed); la Edge Function la
  envuelve con la KEK del operador y reescribe la fila vía service role (`mode='managed'`,
  `dek_managed_ct` puesto, y **todas las columnas passphrase/recovery a NULL** — la passphrase y
  el recovery code **dejan de funcionar**, intencionado; el CHECK `user_keys_mode_coherent` de
  la 0005 ya permite ese estado). La DEK tampoco cambia. La UI (CloudPanel) despliega una
  confirmación con un aviso ámbar que lleva las dos advertencias: NoteFlow pasa a poder leer
  técnicamente las notas (incluidas las ya subidas) y los secretos actuales quedan invalidados.
- El estado público (`CloudSyncStatus`) lleva `keysMode: 'managed' | 'e2ee' | null` (null = sin
  fila o aún desconocido); persiste en `settings.cloudSync.keysMode` como cache de arranque.
- **Downgrade desplegado:** la Edge Function `cloud-keys` está redesplegada con la ruta
  `/downgrade` (no hizo falta migración nueva). Un despliegue sin ella respondería 404
  (`not_found`) al botón del panel.

## Jerarquía de claves (implementada en `electron/cloudCrypto.ts`)
- **Master key (DEK)** aleatoria de 256 bits, generada en cliente al activar la nube.
- **KEK** derivada de una **passphrase** del usuario (PBKDF2-SHA256; los wraps NUEVOS usan
  600.000 iteraciones — `DEFAULT_KDF_ITERATIONS` de `cloudCrypto.ts`, OWASP 2023 —, independiente
  del cifrado por nota de `src/lib/cryptoUtils.ts`, que sigue en 310.000. Las iteraciones se guardan
  por fila (`pass_iterations`/`recovery_iterations`) y todo unwrap — escritorio y CLI — deriva con
  el valor ALMACENADO, así que las filas antiguas a 310.000 siguen abriendo; módulo propio
  en `electron/` porque `tsconfig.electron.json` no puede importar de `src/`) que **envuelve**
  la DEK.
- **Recovery code** aleatorio mostrado UNA vez, que también envuelve la DEK (segunda vía de
  acceso). Formato: 6 grupos de 5 chars (`XXXXX-XXXXX-...`), alfabeto de 32 chars sin ambiguos
  (sin 0/O/1/I) → 150 bits de entropía; el input del usuario se normaliza (mayúsculas, sin
  separadores). Perder passphrase + recovery = **datos irrecuperables** — avisar explícitamente
  en UI.
- Las DEK envueltas se guardan en el servidor (tabla `user_keys` de la migración 0004: una fila
  por usuario con `dek_pass_ct`/`pass_salt`/`pass_iterations` + `dek_recovery_ct`/`recovery_salt`/
  `recovery_iterations`) — el servidor nunca ve la DEK. RLS: solo ownership (select/insert/
  update/delete con `auth.uid() = user_id`); las claves deben poder crearse/leerse siempre,
  también sin suscripción activa.
- **Clave por nota desde el día 1**, envuelta por la master key: habilita compartir (re-envolver
  la clave de esa nota para el destinatario) y rotación sin recifrar todo el corpus.
- **Formato de blob sellado** (todas las columnas `*_ct`): `base64url(iv de 12 bytes || AES-256-
  GCM ciphertext+tag)` — IV aleatorio por operación, viaja con el ciphertext.

## Modelo de datos (migraciones `0004_cloud.sql` + `0008_cloud_seq.sql`)
```
files(user_id, path_key, path_ct, content_ct, key_ct, updated_at, deleted, seq,
      PRIMARY KEY (user_id, path_key))
+ índice (user_id, seq) para el pull incremental (0008)
+ índice (user_id, updated_at) de la 0004 (lo siguen usando los clientes anteriores)
```
- `path_key = HMAC-SHA256(subclave de la DEK, relPath)` en base64url — identificador opaco y
  determinista; no filtra títulos/slugs (el relPath actual contiene el título de la nota). La
  subclave HMAC se deriva de la DEK con HKDF (info `'noteflow-cloud-path'`) para no reutilizar
  la DEK cruda en dos usos.
- `path_ct` = relPath cifrado con la clave de la nota (para reconstruir el árbol en un
  dispositivo nuevo).
- `content_ct` = contenido AES-256-GCM (IV aleatorio por escritura).
- `key_ct` = **clave de la nota envuelta por la DEK, duplicada en cada fila**: las filas de una
  misma carpeta de nota comparten la misma clave de nota, pero cada fila lleva su propia copia
  envuelta — la tabla queda auto-contenida (una fila basta para descifrarse) y permite
  re-envolver por nota para compartir/rotar en el futuro.
- `updated_at` **en claro** (solo filtra timing): lo pone el cliente desde el frontmatter y es la
  base de la resolución de conflictos **histórica** con la **carpeta como unidad** (misma regla que el
  pull del GitHub Sync) — desde la 0014 solo rige para ficheros **sin base conocida**; con base decide
  la `seq` (ver "Fusión en tres vías"). **No sirve como cursor** del pull incremental: es la hora de EDICIÓN, no la de
  subida — una fila que llega tarde al servidor (edición offline drenada del journal, reintento,
  segundo dispositivo que sube su corpus viejo al activar Cloud, reloj desfasado) quedaba por debajo
  del cursor de los demás dispositivos y no les llegaba nunca; y como las secciones heredan el
  `updated_at` del ancla, un `note.md` subido después que sus secciones llegaba con un `updated_at`
  IGUAL al cursor y `gt` lo excluía.
- `seq` (0008) = **número de cambio asignado por el servidor**: un trigger `BEFORE INSERT OR UPDATE`
  (`files_assign_seq`, `security definer` + `search_path = ''`, así `authenticated` no necesita
  grants sobre la secuencia `files_change_seq`) le pone SIEMPRE `nextval` e ignora lo que mande el
  cliente. En un upsert de PostgREST se disparan el BEFORE INSERT y el BEFORE UPDATE; la fila queda
  con la seq del UPDATE (huecos: normales). **Orden de commit = orden de seq por usuario:** una
  secuencia sola no lo garantiza (dos transacciones concurrentes pueden commitear al revés y un
  lector que ve la 11 se saltaría la 10 aún no visible), así que antes del `nextval` se toma un
  `pg_advisory_xact_lock` por usuario (`hashtextextended('noteflow.files.seq:' || user_id, 0)`):
  las escrituras de un mismo usuario se serializan hasta el commit; las de usuarios distintos no se
  bloquean. Basta con orden por usuario porque el cursor lo es (RLS). El lock se toma en **dos**
  triggers con la **misma clave** (es reentrante en la transacción):
  - **De sentencia** (`files_lock_user_writes`, `BEFORE INSERT OR UPDATE … FOR EACH STATEMENT`, con
    `auth.uid()` si no es null): se coge **antes de bloquear ninguna fila**. Sin él había
    **deadlock** entre dos escrituras del mismo usuario (reproducido en PG16): en el `PATCH` del
    tombstone Postgres bloquea la fila *antes* de disparar el BEFORE UPDATE de fila, que luego espera
    el advisory lock; mientras, un upsert del mismo usuario ya tiene el lock (desde su BEFORE INSERT
    de fila) y espera esa fila.
  - **De fila** (`files_assign_seq`, con `new.user_id`): cubre escrituras sin JWT (service role).
  Las dos funciones son `security definer` + `search_path = ''` con `EXECUTE` revocado a
  public/anon/authenticated, y la secuencia tiene `revoke all … from public, anon, authenticated`
  (Supabase concede por defecto privilegios sobre las secuencias de `public`; nadie debe poder hacer
  `nextval`/`setval` sobre el cursor). Backfill de la 0008: filas existentes numeradas por
  `(updated_at, path_key)`. Verificado en un Postgres 16 local: upsert, `seq` del cliente ignorada,
  RLS intacta, un segundo escritor del mismo usuario espera al commit del primero y saca una seq
  mayor, y el caso PATCH-tombstone frente a upsert concurrente del mismo usuario ya no hace deadlock
  (sin el trigger de sentencia se reproduce). La 0008 es **aditiva**: los clientes viejos piden
  columnas explícitas y no mandan `seq`, siguen con su cursor por fecha y sus escrituras reciben seq
  igual.
- **RLS con gating por entitlement:** `select` y `delete` solo piden ownership (un usuario cuya
  suscripción caduca sigue pudiendo bajar y borrar sus datos), pero `insert` y `update` exigen
  además fila en `subscriptions` con product `cloud`/`bundle` y `status = 'active'`. Ojo: el
  tombstone (`deleted = true` vía update) también queda gateado — sin suscripción, propagar
  borrados es vía `DELETE` físico.

## Sesión de claves (`electron/cloudKeys.ts`, tramo 2 — implementada)
- `setupCloudKeys(passphrase)`: genera DEK + recovery code, envuelve la DEK con ambas KEKs, sube
  la fila `user_keys` (rechaza si ya existe una — rotación de claves será un flujo explícito
  futuro) y **devuelve el recovery code UNA vez** (jamás se persiste ni se loguea).
- `unlockCloudKeys(secret)`: baja `user_keys` e intenta desenvolver **como passphrase primero**;
  si falla y el input tiene la forma exacta de un recovery code (30 chars normalizados,
  `looksLikeRecoveryCode` en `cloudCrypto.ts` — validado ANTES de derivar, para dar error claro),
  lo intenta como recovery. `lockCloudKeys()` descarta la DEK; estado
  `unlocked | locked | no-keys` (`no-keys` = confirmado que la cuenta no tiene fila `user_keys`).
- **La DEK vive SOLO en memoria del main** — nunca cruza al renderer ni toca disco en claro.
  **Cache de conveniencia (decisión):** la DEK se persiste cifrada con `safeStorage` en
  `settings.cloudSync.encryptedDek` para no pedir la passphrase en cada arranque
  (`initCloudKeys()` la restaura en el boot) — **SOLO si `safeStorage.isEncryptionAvailable()`**;
  jamás con el fallback base64 que se usa para tokens (una master key en base64 en disco anularía
  el E2EE). `lockCloudKeys()` borra también la cache.
- Helper `supabaseRest()` exportado (PostgREST con token fresco por request vía
  `account.getAccessTokenResult()`; sin token lanza un error etiquetado por motivo, ver
  `cloudAccessErrors.ts` en `.agents/context/monetization/account.md` § 2) — lo reutiliza `cloudSync.ts`.

## Futuro (no-foco, solo dejar la puerta abierta)
- **Historial de versiones:** ✅ implementado (ver arriba), capturado en el servidor por trigger en
  vez de con inserts del cliente. Posibles ampliaciones: UI en el móvil, recuperar notas enteras
  borradas, restaurar por id en el CLI.
- **Compartir notas:** re-envolver la clave de la nota para otro usuario + RLS (por eso
  clave-por-nota desde el inicio).
- **Acceso web:** requeriría crypto client-side en el navegador; posible pero lejos del roadmap.
