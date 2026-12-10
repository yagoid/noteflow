# Conectar el CLI a GitHub desde la app en Windows copia el token a una clave propia del CLI

Fecha: 2026-11 · Ámbito: `electron/cliConnectLogic.ts`

## Decisión

En Windows (donde el `settings.json` del CLI es el de la app) o con un `githubSync` cuyo token el CLI no
puede leer, «Connect» no toca `githubSync`: guarda una copia del token en `cliGithubToken = { owner,
token }`, solo si `githubSync` es el mismo owner/repo. El CLI usa esa copia solo si su `owner` coincide
con el del `githubSync`. En macOS/Linux, donde el CLI tiene su propio fichero, se escribe su `githubSync`.

## Motivo

La app cifra su token con `safeStorage` (`safe:`), que el CLI no puede leer, y reescribe `githubSync`
desde su caché en memoria en cada push/pull, así que pisaría cualquier cambio del CLI en esa clave. La
copia aparte no toca nada de la app y `lastSync`/estado siguen compartidos.

## Descartado

- Escribir el token en claro en `githubSync` (o que el usuario haga `noteflow login` en Windows): degrada
  el token cifrado de la app.
- Compartir el token sin copia: el CLI no puede descifrar `safe:`.
