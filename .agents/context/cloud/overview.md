# NoteFlow Cloud: modos, claves y modelo de datos

- [NoteFlow Cloud: dónde está cada cosa](#noteflow-cloud-dónde-está-cada-cosa)
- [Modos de cifrado (managed | e2ee)](#modos-de-cifrado-managed--e2ee)
- [Jerarquía de claves (`electron/cloudCrypto.ts`)](#jerarquía-de-claves-electroncloudcryptots)
- [Sesión de claves (`electron/cloudKeys.ts`)](#sesión-de-claves-electroncloudkeysts)
- [Modelo de datos (`files`)](#modelo-de-datos-files)
- [Contrato con el servidor: migraciones y despliegue](#contrato-con-el-servidor-migraciones-y-despliegue)
- [Futuro](#futuro)

## NoteFlow Cloud: dónde está cada cosa

NoteFlow Cloud es la nube de notas cifrada de pago (Supabase). Este fichero cubre los modos de cifrado,
las claves y el esquema. El resto:

- Motor de la app (subidas, borrados, journal, ciclo, tiempo real, cuenta): `.agents/context/cloud/engine.md`.
- Pull, fusión en tres vías, bootstrap de bases y copias de conflicto: `.agents/context/cloud/pull.md`.
- Cerrar sesión y Ajustes → Sync: `.agents/context/cloud/settings.md`.
- Historial de versiones: `.agents/context/cloud/versions.md`.
- Cliente del CLI: `.agents/context/cloud/cli.md`.
- Lo común con GitHub (base por disco, fusión por ítems, la edición gana al borrado, metadatos de raíz,
  coordinación app ↔ CLI): `.agents/context/sync.md`. El origen del dir de notas: `.agents/context/sync/origin.md`.

## Modos de cifrado (managed | e2ee)

Decisión: `.agents/decisions/cloud-encryption-modes.md`.

### `managed` (estándar, por defecto)

- La DEK se genera en el cliente y se deposita envuelta por la KEK del operador (secret `CLOUD_MANAGED_KEK`,
  32 bytes base64, que solo conoce la Edge Function `supabase/functions/cloud-keys`; lógica pura en su
  `logic.ts`, tests en `tests/supabase/cloud-keys.test.ts`). El usuario no guarda ningún secreto.
- Rutas de la Edge Function: `setup {dek}` (409 si ya hay fila, mismo contrato que el setup e2ee),
  `unlock` → `{dek}` (404 sin fila; 409 si la fila es e2ee) y `downgrade {dek}` (404 sin fila; 409
  `already_managed`). Sin gating por entitlement (espejo de la RLS de `user_keys`: las claves siempre se
  pueden crear y leer). Se despliega con verify JWT.
- **Un usuario managed con sesión iniciada nunca ve una pantalla de desbloqueo.** `autoUnlockManaged`
  (single-flight, nunca lanza) se intenta en el arranque, al pasar a signed-in, en el tick del autosync y
  desde la UI (IPC `cloud:auto-unlock`, sondeo de 10 s del panel mientras esté `locked` + managed).
  Offline → `locked` con reintento silencioso.

### `e2ee` (privado, opcional)

Passphrase + recovery code. El servidor nunca ve la DEK; perder los dos deja los datos irrecuperables (la
UI lo avisa).

### Esquema de los modos (migración `0005_cloud_managed.sql`)

- Columnas de passphrase/recovery de `user_keys` NULLABLE, `mode text not null default 'e2ee'` (el default
  deja correctas las filas anteriores sin backfill), `dek_managed_ct` y el CHECK `user_keys_mode_coherent`
  (managed exige `dek_managed_ct`; e2ee, el juego completo passphrase + recovery).
- `dek_managed_ct` lo escribe solo el service role, por convención: un write directo del cliente es inocuo
  porque no conoce la KEK del operador.

### Cambios de modo

- **managed → e2ee** (`upgradeCloudKeysToE2ee`, IPC `cloud:upgrade-e2ee`): requiere `unlocked`; envuelve la
  DEK vigente con la passphrase nueva y un recovery code nuevo. El PATCH es condicional
  (`user_keys?user_id=eq.<uid>&mode=eq.managed`, `return=representation`): si actualiza 0 filas, otro
  dispositivo ya pasó la cuenta a e2ee → se guarda `keysMode='e2ee'`, se descarta el recovery code generado
  y se devuelve `errorCode: 'already-e2ee'`. Motivo: un dispositivo con el modo obsoleto re-envolvería
  encima e invalidaría en silencio la passphrase y el recovery code del primero.
- **e2ee → managed** (`downgradeCloudKeysToManaged`, IPC `cloud:downgrade-managed`): explícito y confirmado
  en la UI, nunca silencioso. El cliente envía la DEK vigente a `cloud-keys/downgrade`, que la envuelve con
  la KEK del operador y pone a NULL todas las columnas de passphrase/recovery: dejan de funcionar, a
  propósito. La confirmación avisa de las dos cosas (NoteFlow podrá leer las notas, también las ya subidas;
  los secretos actuales quedan invalidados). Un despliegue de `cloud-keys` sin la ruta `/downgrade`
  responde 404 al botón.
- En los dos sentidos **la DEK no cambia** (no se recifra el corpus).
- **Refresco del modo** (`refreshKeysMode()`, IPC `cloud:refresh-keys-mode`, best-effort): lo llama el
  panel de Cloud al montarse, porque un dispositivo desbloqueado nunca vuelve a preguntar
  (`autoUnlockManaged` sale pronto con la DEK en memoria) y no se enteraría de un cambio de modo hecho en
  otro.
- `CloudSyncStatus.keysMode` (`'managed' | 'e2ee' | null`; null = sin fila o desconocido) se guarda en
  `settings.cloudSync.keysMode` como cache de arranque. Es estado de la cuenta: se borra al cerrar sesión
  (`.agents/context/cloud/settings.md` § "Cerrar sesión").

## Jerarquía de claves (`electron/cloudCrypto.ts`)

- **DEK** (master key) aleatoria de 256 bits, generada en el cliente al activar la nube.
- **KEK de passphrase:** PBKDF2-SHA256. Los wraps nuevos usan 600.000 iteraciones (`DEFAULT_KDF_ITERATIONS`),
  independiente del cifrado por nota de `src/lib/cryptoUtils.ts` (310.000). Las iteraciones se guardan por
  fila (`pass_iterations`/`recovery_iterations`) y todo unwrap, en la app y en el CLI, deriva con el valor
  **almacenado**: las filas antiguas a 310.000 siguen abriendo. El módulo vive en `electron/` porque
  `tsconfig.electron.json` no puede importar de `src/`.
- **Recovery code:** se muestra una sola vez y también envuelve la DEK. 6 grupos de 5 caracteres de un
  alfabeto de 32 sin ambiguos (sin 0/O/1/I) → 150 bits; la entrada se normaliza (mayúsculas, sin
  separadores).
- Las DEK envueltas viven en `user_keys` (una fila por usuario). RLS solo de ownership: las claves deben
  poder crearse y leerse siempre, también sin suscripción.
- **Clave por nota** envuelta por la DEK desde el principio: permite compartir (re-envolver la clave de una
  nota para otro usuario) y rotar sin recifrar el corpus.
- **Blob sellado** (todas las columnas `*_ct`): `base64url(iv de 12 bytes || AES-256-GCM ciphertext+tag)`,
  IV aleatorio por operación.

## Sesión de claves (`electron/cloudKeys.ts`)

- `setupCloudKeys(passphrase)` rechaza si ya hay fila (rotar claves sería un flujo explícito aparte) y
  devuelve el recovery code una vez; nunca se persiste ni se loguea.
- `unlockCloudKeys(secret)` prueba primero como passphrase y, si falla y la entrada tiene la forma exacta de
  un recovery code (`looksLikeRecoveryCode`, comprobado antes de derivar para dar un error claro), como
  recovery. Estados `unlocked | locked | no-keys` (`no-keys` = confirmado que no hay fila).
- **La DEK vive solo en la memoria del proceso main**: nunca cruza al renderer ni toca disco en claro.
  Cache de conveniencia cifrada con `safeStorage` en `settings.cloudSync.encryptedDek`, **solo si
  `safeStorage.isEncryptionAvailable()`**; nunca con el fallback base64 que se usa para tokens (una master
  key en base64 en disco anularía el E2EE). Sin `safeStorage` no se cachea (managed vuelve a pedirla al
  servidor en cada arranque). `lockCloudKeys()` borra también la cache.
- `supabaseRest()` (PostgREST con token fresco por petición; sin token lanza un error etiquetado por motivo,
  `cloudAccessErrors.ts`, ver `.agents/context/monetization/account.md` § "Token con resultado discriminado") lo reutilizan el motor y el historial.

## Modelo de datos (`files`)

`files(user_id, path_key, path_ct, content_ct, key_ct, updated_at, deleted, seq)`, PK `(user_id, path_key)`,
índice `(user_id, seq)` para el pull (0008) y `(user_id, updated_at)` de la 0004 (lo usan los clientes
anteriores).

- `path_key` = HMAC-SHA256 del relPath con una subclave de la DEK (HKDF, info `'noteflow-cloud-path'`, para no
  reutilizar la DEK cruda en dos usos), en base64url. Opaco y determinista: el relPath contiene el título de
  la nota. Consecuencia: para listar una carpeta hay que bajar y descifrar todas las rutas
  (`.agents/context/cloud/engine.md` § "Borrados con lápidas").
- `path_ct` = relPath cifrado con la clave de la nota (reconstruye el árbol en un dispositivo nuevo).
- `key_ct` = la clave de la nota envuelta por la DEK, **duplicada en cada fila** de la carpeta: una fila
  basta para descifrarse y se puede re-envolver por nota.
- `updated_at` va en claro (solo filtra timing) y lo pone el cliente (`.agents/context/cloud/engine.md`
  § "`updated_at` por fila"). **No sirve de cursor** (`.agents/decisions/cloud-seq-cursor.md`) y solo decide
  conflictos en carpetas sin base.
- `seq` (0008) = número de cambio del servidor:
  - El trigger `files_assign_seq` le pone siempre `nextval` e ignora lo que mande el cliente. En un upsert de
    PostgREST se disparan el BEFORE INSERT y el BEFORE UPDATE; quedan huecos, es normal.
  - **Orden de commit = orden de `seq` por usuario:** antes del `nextval` se toma un
    `pg_advisory_xact_lock` por usuario (`hashtextextended('noteflow.files.seq:' || user_id, 0)`). Las
    escrituras de un usuario se serializan hasta el commit; las de usuarios distintos no se bloquean.
  - El lock se toma en **dos** triggers con la misma clave (es reentrante): uno de sentencia
    (`files_lock_user_writes`, con `auth.uid()`), que lo coge **antes de bloquear ninguna fila**, y el de fila
    (`files_assign_seq`, con `new.user_id`) para escrituras sin JWT (service role). Trampa: sin el de
    sentencia hay deadlock (reproducido en PG16): en el PATCH de una lápida Postgres bloquea la fila antes del
    BEFORE UPDATE de fila, que espera el advisory lock que ya tiene un upsert del mismo usuario que espera esa
    fila.
  - Las funciones son `security definer` + `search_path = ''` con `EXECUTE` revocado a public/anon/authenticated,
    y la secuencia `files_change_seq` tiene `revoke all` a esos roles (Supabase concede privilegios por
    defecto sobre las secuencias de `public`; nadie debe poder hacer `nextval`/`setval` sobre el cursor).
  - **Toda RPC nueva que escriba en `files` toma primero el mismo advisory lock** (lo hacen 0011, 0014 y la
    captura de versiones): así comprobación y escritura son atómicas frente a cualquier otra escritura del
    usuario, sin deadlocks.
- **RLS con gating por entitlement:** `select` y `delete` solo piden ownership (quien deja de pagar puede
  bajar y borrar sus datos); `insert` y `update` exigen fila en `subscriptions` con product `cloud`/`bundle`
  y `status = 'active'`. Trampa: la lápida es un `update`, así que también queda gateada; sin suscripción
  solo se puede borrar con `DELETE` físico (`.agents/context/cloud/engine.md` § "Borrados con lápidas").

## Contrato con el servidor: migraciones y despliegue

- **Una migración se aplica antes de publicar el cliente que la usa.** Todas las de Cloud son aditivas: los
  clientes anteriores siguen funcionando con ellas. Se aplican con `supabase db push` (el tracking remoto está
  saneado). Runbook: `supabase/README.md` § 7.
- Qué pasa si un cliente nuevo encuentra el servidor sin la migración:
  - `0004_cloud.sql` (`user_keys`, `files`, RLS), `0005_cloud_managed.sql` (modos) y
    `0006_cloud_realtime.sql` (añade `files` a la publicación `supabase_realtime`): base de todo lo demás.
  - `0008_cloud_seq.sql`: el pull recibe 400 (error visible, sin pérdida).
  - `0011_cloud_conditional_upsert.sql` (`cloud_upsert_file`): cae al upsert ciego, sin la protección.
  - `0014_cloud_base_seq_upsert.sql` (`cloud_upsert_file_v2`): cae a la 0011 el resto de la sesión; el pull
    sigue fusionando en tres vías, pero las subidas se deciden por `updated_at`.
  - `0016`/`0017` (historial): 404 `PGRST202` en la captura (`.agents/context/cloud/versions.md`).
- La Edge Function `delete-account` borra también `file_versions`; redesplegarla si cambian las tablas de
  Cloud.
- En `subscriptions` la única fila `provider='manual'` es la del operador (`provider_ref='operator-comp'`,
  ver `.agents/context/monetization/account.md` § "Cuenta del operador y accesos regalados"): no borrar filas `manual` en bloque; se conserva para
  poder reactivarla.

## Futuro

- **Compartir notas:** re-envolver la clave de la nota para otro usuario + RLS (por eso la clave por nota).
- **Acceso web:** requeriría cripto en el navegador; posible, fuera del roadmap.
- Ampliaciones del historial: `.agents/context/cloud/versions.md` § "Fuera de alcance".
