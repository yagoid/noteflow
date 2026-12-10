# El pull de Cloud avanza por una `seq` que asigna el servidor, no por `updated_at`

Fecha: 2026-10 · Ámbito: `supabase/migrations/0008_cloud_seq.sql`, `electron/cloudSyncLogic.ts`

## Decisión

Cada escritura en `files` recibe del servidor (trigger) un número de cambio `seq`, en orden de commit por
usuario. El pull incremental pide `seq > pullSeq` con paginación keyset sobre `seq`, y el dispositivo
guarda dos marcas: `pullSeq` (máxima `seq` reconciliada) y `lastSync` (hora de pared, para la regla de
borrado y la UI).

## Motivo

`updated_at` es la hora de edición, no la de subida. Una fila que llega tarde al servidor (edición offline
drenada del journal, reintento, segundo dispositivo que sube su corpus al activar Cloud, reloj desfasado)
quedaba por debajo del cursor de los demás y no les llegaba nunca. Además las secciones heredan el
`updated_at` del ancla, y un `note.md` subido después que sus secciones llegaba con un valor igual al
cursor y `gt` lo excluía.

Una secuencia sola no garantiza orden de commit (dos transacciones pueden commitear al revés y un lector
saltarse la menor aún invisible): por eso el advisory lock por usuario antes del `nextval`.

## Descartado

- Cursor por `updated_at` (el de las versiones anteriores, `pullCursor`): pierde las filas que llegan tarde.
- Paginación por offset o `Range`: se desplaza si se escriben filas a mitad del pull.
- Serializar las escrituras de todos los usuarios: basta con el orden por usuario, porque el cursor lo es (RLS).
