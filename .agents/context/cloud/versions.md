# NoteFlow Cloud: historial de versiones

- [Historial de versiones (migraciones 0016 + 0017)](#historial-de-versiones-migraciones-0016--0017)
- [Modelo de datos (`file_versions`)](#modelo-de-datos-file_versions)
- [Reglas de captura](#reglas-de-captura)
- [Límites, acceso y purga](#límites-acceso-y-purga)
- [Captura antes de restaurar (`cloud_snapshot_file`)](#captura-antes-de-restaurar-cloud_snapshot_file)
- [Clientes](#clientes)
- [Fuera de alcance](#fuera-de-alcance)

## Historial de versiones (migraciones 0016 + 0017)

Cada fichero sincronizado con Cloud (en la práctica, cada sección y su `note.md`) guarda versiones anteriores
que el usuario puede ver, comparar y restaurar. Es la ventaja de Cloud frente a GitHub en este terreno:
historial por sección, dentro de la app y restaurable, frente a los commits en bruto del repo.

Decisión (captura en el servidor por trigger): `.agents/decisions/cloud-server-side-versions.md`.

## Modelo de datos (`file_versions`)

`file_versions(id, user_id → auth.users on delete cascade, path_key, path_ct, content_ct, key_ct, updated_at,
seq, size, reason, created_at)`, índice único `(user_id, path_key, seq)` (0017) e índice `(created_at)` para la
purga.

- `path_ct`, `content_ct`, `key_ct`: **copia literal** de la fila de `files` sustituida; el servidor no descifra
  nada, también en e2ee. El cliente las descifra como una fila de `files` y comprueba que el `path_key` es el
  del fichero.
- `updated_at` = hora de **edición** del contenido guardado (la de la fila sustituida); `created_at` = cuándo
  se sustituyó (lo usan la ventana de 10 min y la retención); `seq` = la de la fila sustituida (orden fiable);
  `size` = `octet_length(content_ct)`.
- `reason`: `edit` · `delete` · `shrink` · `manual`.
- Fuera de la publicación de Realtime: se lee bajo demanda.

## Reglas de captura

Trigger `files_capture_version` (`AFTER UPDATE … FOR EACH ROW`, `security definer`, `search_path = ''`), solo
si `old.deleted = false and old.content_ct <> '' and old.content_ct is distinct from new.content_ct`:

- `edit`: como mucho **una por fichero cada 10 min** (una ráfaga de autoguardados deja el contenido de antes de
  la ráfaga).
- `delete`: siempre antes de una lápida, ignorando la ventana.
- `shrink`: siempre antes de una reducción grande (contenido nuevo < la mitad **y** ≥ 1 KiB menos); las
  pequeñas cuentan como `edit`.
- `manual`: la RPC `cloud_snapshot_file`.
- No generan versión: un INSERT sin conflicto (fichero nuevo), resucitar una lápida, los cambios que no tocan
  `content_ct` ni los DELETE físicos.
- Cuando corre el trigger ya está tomado el advisory lock por usuario de la 0008: la ventana y la poda no
  tienen carreras ni deadlocks nuevos.

## Límites, acceso y purga

- Por fichero (`(user_id, path_key)`): **30 días**, **100 versiones** y **20 MB** (suma de `size`); se podan las
  más antiguas y la más reciente se conserva siempre, aunque sola pase de 20 MB.
- Dónde vive cada límite: la retención en `public.file_versions_retention()` (la usan la RLS y la purga, así no
  divergen); 100 / 20 MB en `public.file_versions_prune(uuid, text)` (la comparten trigger y RPC); 10 min y
  1 KiB en el `declare` de `files_capture_version()`. Cambiar un límite = migración nueva con
  `create or replace function` (runbook en `supabase/README.md` § 7.1).
- RLS de **solo lectura**: una política `select` para `authenticated` con `auth.uid() = user_id and created_at >
  now() - file_versions_retention()`; sin políticas ni grants de escritura (solo escriben el trigger, la RPC,
  la purga y las cascadas). La retención la aplica la RLS al leer.
- El borrado físico es `public.purge_file_versions()` (service role); la migración **no** lo programa:
  programarlo con `pg_cron` es un paso del operador (`supabase/README.md` § 7.1, paso 4). Sin él, lo caducado no se ve pero
  ocupa espacio.
- `delete-account` borra `file_versions` justo después de `files` (y la cascada desde `auth.users` también).
  La política de privacidad (`/privacy`) recoge los 30 días.

## Captura antes de restaurar (`cloud_snapshot_file`)

- Para el servidor, restaurar es una edición normal: dentro de la ventana de 10 min el trigger no guardaría el
  texto que la restauración sustituye. Por eso los clientes llaman antes a
  `POST /rest/v1/rpc/cloud_snapshot_file {"p_path_key": …}`, que copia la fila **viva** con `reason = 'manual'`
  y aplica la poda.
- Devuelve `true` (también si esa `seq` ya estaba guardada: idempotente por el índice único y
  `on conflict do nothing`, que usa también el trigger) o `false` (no existe o es una lápida).
- Es `security definer`: comprueba a mano `auth.uid()` y la misma entitlement que el insert de `files` (si no,
  42501 → 403) y toma el mismo advisory lock. `EXECUTE` solo para `authenticated`. Sin la 0017 → 404
  `PGRST202`.

## Clientes

- **Escritorio:** `electron/cloudVersions.ts` + lógica pura en `electron/cloudVersionsLogic.ts`; IPC
  `cloud:versions-list` / `cloud:versions-get` / `cloud:versions-snapshot` (`.agents/context/architecture.md`).
  Antes de capturar sube lo pendiente de ese fichero con `cloudSync.flushPathForSnapshot`. Leer no exige
  `cloudSync.enabled`; capturar sí. Panel en `src/components/VersionHistory/` (lógica en
  `src/lib/versionHistory.ts`); la restauración, en `.agents/context/editor/sections.md` § "Historial de
  versiones: restaurar una sección".
- Cada versión muestra **las dos horas**, `editedAt → savedAt` (`versionTimeRange`): solo `editedAt` confundía,
  porque la versión creada al editar a las 16:13 lleva la hora en que se escribió el texto **anterior**. La
  agrupación por días y el nombre de «Restore as new section» usan `editedAt`.
- **CLI:** `noteflow history` (`.agents/context/cli/core.md` § "Superficie de comandos"). Si no consigue
  capturar antes, no restaura salvo con `--force`.
- **Móvil:** el servidor ya captura sus ediciones; la app móvil aún no muestra el historial.

## Fuera de alcance

- Sin historial en la app ni en el CLI: notas con contraseña (el servidor guarda sus versiones, pero ningún
  cliente las expone), `localOnly` (no se suben), notas vinculadas y ventanas sticky.
- El historial va atado al relPath: **renombrar la nota (su carpeta) deja de mostrar el historial anterior**.
- No hay restaurar por id en el CLI (los índices se desplazan si llega una versión nueva), ni historial de notas
  enteras borradas, ni diffs en el servidor (en e2ee no podría), ni UI en el móvil.
