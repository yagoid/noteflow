# Cloud borra con lápidas (`deleted = true`), no con DELETE físico ni por ausencia

Fecha: 2026-07 · Ámbito: `electron/cloudSync.ts`, `electron/cloudSyncLogic.ts` (`planRemoteDelete`)

## Decisión

Borrar un fichero remoto es `PATCH deleted=true, content_ct=''`, conservando `path_ct` y `key_ct`. Los
demás dispositivos aplican la lápida en su pull incremental. El `DELETE` físico solo se usa cuando la RLS
rechaza el PATCH y se ha **verificado** en esta ejecución que no hay entitlement `cloud`.

## Motivo

El pull incremental solo ve filas que cambiaron: una fila que desaparece no le llega a nadie, así que no
puede haber borrado por ausencia. La lápida conserva la ruta cifrada y la clave, lo que permite
resucitar la nota subiendo encima (la edición gana al borrado) y capturar la versión borrada en el
historial (`reason = 'delete'`).

## Descartado

- Borrado por ausencia (como GitHub con el tree): el pull por `seq` no lo puede detectar.
- `DELETE` físico siempre: los otros dispositivos nunca se enteran y la nota vuelve con su siguiente
  subida.
- `DELETE` físico con entitlements desconocidas o solo cacheadas: una cache vieja borraría sin avisar a
  nadie; se lanza y la op sigue en el journal hasta verificar.
