# NoteFlow Cloud cifra en dos modos: estándar (managed) por defecto y privado (e2ee) a elección

Fecha: 2026-07 · Ámbito: `electron/cloudKeys.ts`, `supabase/functions/cloud-keys/`

## Decisión

Modelo de Obsidian Sync. El modo estándar `managed` es el de por defecto: la DEK se genera en el cliente y
se deposita en el servidor envuelta por la KEK del operador, así que el usuario no guarda ningún secreto. El
modo privado `e2ee` es opcional: passphrase + recovery code, y el servidor solo ve texto cifrado. Se puede
pasar de uno a otro en los dos sentidos, siempre de forma explícita y confirmada, sin cambiar la DEK.

## Motivo

Obligar a todo usuario a custodiar una passphrase es hostil para el usuario medio y convierte el cifrado
en un peaje; el E2EE queda como ventaja de privacidad para quien la quiere. La UI dice con honestidad que
en `managed` NoteFlow podría técnicamente leer las notas.

## Descartado

- E2EE para todos (la decisión original): passphrase obligatoria y datos irrecuperables al perderla.
- No ofrecer el paso de privado a estándar para no debilitar el cifrado: se ofrece, pero confirmado y con
  aviso; nunca en silencio.
- Rotar la DEK al cambiar de modo: cambia todos los `path_key` (HMAC derivado de la DEK) y obliga a volver
  a subir el corpus entero. Las notas subidas en `managed` pudieron ser legibles para el operador: se
  avisa, no se resuelve.
