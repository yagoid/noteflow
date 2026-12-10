# El historial de versiones de Cloud lo captura el servidor con un trigger

Fecha: 2026-11 · Ámbito: `supabase/migrations/0016_cloud_file_versions.sql`, `supabase/migrations/0017_cloud_file_versions_snapshot.sql`

## Decisión

Un trigger `AFTER UPDATE` sobre `files` copia la fila sustituida (los mismos blobs cifrados) a
`file_versions`: como mucho una versión `edit` por fichero cada 10 min, y siempre antes de una lápida
(`delete`) o de una reducción grande (`shrink`). Antes de restaurar, el cliente pide una captura `manual`
con la RPC `cloud_snapshot_file`.

## Motivo

Vale para todos los clientes (escritorio, CLI, móvil y versiones antiguas) sin que hagan nada, no depende
de que un dispositivo conserve la copia y ningún cliente se la puede saltar. Coste: como mucho una
escritura extra cada 10 min por fichero. El servidor no descifra nada, así que funciona igual en e2ee.

## Descartado

- Inserts desde el cliente (el diseño inicial): solo cubre a los clientes actualizados y a los que no
  fallan entre guardar y registrar.
- Diffs en el servidor: con e2ee no puede leer el contenido.
