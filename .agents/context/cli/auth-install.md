# CLI: logins, conexión desde la app e instalación de la skill

## Logins en dos pasos y conexión desde la app

**Logins en dos pasos para agentes (v2.6.0).** Un agente de IA no tiene stdin (el `cloud login`
interactivo sale con exit 1 sin él) ni puede dejar un comando bloqueado ~15 min (el polling del
Device Flow de `login`). Por eso ambos logins tienen una variante no interactiva y no bloqueante,
y al humano solo le queda autorizar en GitHub o dar el código del email:
- **Cloud:** `cloud login <email> --send-code` envía el OTP y sale con 0; `cloud login <email>
  --code <código>` **no** reenvía email, normaliza con `normalizeOtpCode` y gasta **un** `/verify`
  (inválido/caducado → exit 1, reintentable con el mismo código o con un `--send-code` nuevo). La
  validación de flags (`planCloudLogin`: email obligatorio como argumento, `--send-code` ⊕ `--code`)
  es pura; `sendCloudOtp`/`verifyCloudOtp` son comunes, y lo que pasa tras obtener la sesión
  (`finishCloudLogin`: `saveCliAccount`, puerta del origen del dir de notas y `--merge` (v2.14.0),
  `bindCliCloudToAccount`, `patchCliCloud`, línea `Cloud keys:`, pull en managed, `--no-pull`) es **la
  misma función** para el flujo interactivo y `--code`.
- **GitHub:** `login [repo] --no-wait` pide el device code, lo imprime (abre el navegador
  best-effort; con `--json`, `{ verificationUri, userCode, expiresAt, repo }`) y guarda la concesión
  pendiente en `settings.cliGithubLogin` (`{ deviceCode, userCode, verificationUri, interval,
  expiresAt, repo, owner?, noPull?, merge? }`, clave propia del CLI, `writeSettings` → 0600). `login --finish` la
  valida (`checkPendingGithubLogin`: ausente/mal formada o caducada → exit 1 pidiendo `--no-wait`
  otra vez), hace el polling con el **primer intento inmediato** (respeta `interval`/`slow_down`) y
  sigue por `completeGithubLogin`, el mismo final que el login interactivo (owner, `ensureRepo` → `repoId`,
  reglas `sameRepo`/`clearGithubBases`, puerta del origen `githubOriginAfterLogin`, `pullAfterLogin`). El pendiente se borra en cuanto el polling
  termina (token concedido, caducado o error definitivo como `access_denied`). Un fallo de red
  **durante el polling** (o que el timeout de la herramienta del agente corte el comando) lo
  conserva y basta repetir `--finish`. Uno **después** de recibir el token (`GET /user`,
  `ensureRepo`) ya no: GitHub da un token por device code, así que el pendiente se borra antes de
  conectar y un `--finish` repetido dice `No pending GitHub login` → empezar con `--no-wait`. **Repo con `--finish`:** manda el del pendiente; uno distinto es error sin tocar nada
  (`resolveFinishRepo`) — nunca se cambia de repo en silencio.
- **Pista `desktopApp` en `status --json`/`cloud status --json`** (aditiva): `{ cloudSignedIn,
  cloudSyncEnabled, cloudEmail?, github: { owner, repo } | null }` leído del `settings.json` de la app (`desktopSettingsCandidates`:
  `<appData>/NoteFlow/settings.json` — el userData de Electron usa el `productName`; en Windows es
  el mismo fichero que el del CLI, en macOS/Linux otro), `null` si no se encuentra. En Linux **no**
  se mira `~/.config/noteflow` como respaldo: es el fichero del propio CLI y existe sin la app (daría
  un falso "no" en vez de `null`). Única excepción
  a "nunca leer `settings.account`": solo la **presencia** de la sesión (misma regla que
  `getAccountStatus`: refresh token + userId) y el email, que la app guarda en claro; el token no
  sale. `github` = owner/repo del `githubSync` de la app (sin token): en Windows el caso GitHub ya
  se ve con `github.tokenAccessible: false`, pero en macOS/Linux el `githubSync` del CLI vive en
  otro fichero y esta es la única forma de saberlo. Así el agente propone al usuario el mismo
  backend que usa en la app. Protocolo del agente en la skill (`cli/noteflow-cli/SKILL.md`
  § "Ofrécete a activar el sync"). Tests en `tests/cli/agentLogin.test.ts`.

**Origen del dir de notas en el CLI (v2.14.0).** Cambiar de repo (`login`) o de cuenta (`cloud login`)
con notas sincronizables del anterior en disco ya no sincroniza: guarda la conexión, no hace el pull y
explica; `push`/`pull` salen con exit 1 y las escrituras quedan en local con una línea `Not synced to …`
hasta que se resuelve con `noteflow origin merge` / `--merge`, o se cancela con `logout` / `cloud logout`
(no interactivo a propósito: lo usan agentes y scripts; "usar solo lo remoto" es de la app). Detalle de la
puerta GitHub en `.agents/context/sync/provider.md` § "El CLI con GitHub"; la de Cloud en `monetization.md` § "Cliente CLI
(headless)"; protocolo del agente en la skill `noteflow-cli` (§ "Notas de otro repo o cuenta").

**Conectar también el CLI desde la app (Ajustes → Sync, CLI v2.10.0).** La fila "noteflow CLI" de la
lista de datos de la vista general (`CliConnectRow`, estado en el hook `useCliConnect`, que también
alimenta el nodo CLI del mapa) da al CLI **su propio** acceso al backend activo (Cloud activo con
sesión, o GitHub conectado sin Cloud; solo existe en la vista general, así que nunca para el backend
en pausa). Compacta en reposo (badge Connected / Not connected + botón) y se despliega en la misma
fila mientras hay un flujo (código por email, aviso e2ee, errores); con la elección de origen de ese
backend pendiente, Connect queda deshabilitado con la explicación debajo y main responde
`originChoicePending` (`.agents/context/sync/origin.md` § "Origen del dir de notas"); IO en `electron/cliConnect.ts`, reglas
puras en `electron/cliConnectLogic.ts` (tests en `tests/electron/cliConnectLogic.test.ts`). El estado
se lee del `settings.json` **del CLI** (`cliSettingsPath`, espejo de `getSettingsDir()`), así que un CLI
conectado desde la terminal también sale como conectado ("Connected with {target}." en la fila del CLI).
**Versión Microsoft Store:** no lleva CLI (sin `PATH`; en Windows el CLI solo llega con el instalador NSIS),
así que `CliConnectRow` muestra solo una explicación —nunca el estado/Desconectar de un `cliAccount`
heredado de una instalación directa— y `cliConnect.ts` responde `cliMissing`. Ver `release.md` § Microsoft Store.
- **Cloud (código, sin cambios en el servidor):** la app ejecuta el CLI empaquetado
  (`resources/cli/noteflow.js`; en dev `cli/noteflow.js`) con `process.execPath` +
  `ELECTRON_RUN_AS_NODE=1` (sin Node instalado; stdin cerrado, timeout 60 s): `cloud login <email>
  --send-code` y luego `--code <código> --no-pull` (sin pull: la app ya sincroniza esas notas), con
  el email de la cuenta de la app. Así la sesión es la del CLI (`cliAccount`/`cliCloud`, escrita por
  el propio CLI): **nunca** se comparte la de la app (GoTrue rota el refresh token). Errores del CLI
  → `classifyCliCloudError` (su línea `Error:`). Desconectar = `cloud logout` del CLI. Si las claves
  de la cuenta de la app son **e2ee** (`getCloudStatus().keysMode`), la sección muestra un aviso
  ámbar (antes y después de conectar, si el CLI está en esa misma cuenta): el CLI solo sincroniza
  desbloqueando con la passphrase (prompt en cada ejecución o `NOTEFLOW_CLOUD_PASSPHRASE`), así que
  "CLI connected" no implica que un agente pueda sincronizar.
- **GitHub (sin código, copia del token tras confirmar):** el CLI lo guarda en base64, sin el llavero
  del sistema (lo dice el diálogo). Regla dura: **nunca** sobrescribir ni degradar el
  `githubSync.encryptedToken` cifrado (`safe:`) de la app. `planGithubConnect`:
  - **Windows** (`isCliSettingsShared`: `%APPDATA%\noteflow` es el userData de la app instalada,
    también cuando la instancia en curso usa otro user-data-dir, como `npm run dev`) o cualquier
    `githubSync` con token ilegible para el CLI → el `githubSync` no se toca; el token va a la clave
    propia del CLI **`cliGithubToken` = `{ owner, token: base64 }`**, solo si ese `githubSync` es el
    mismo owner/repo (sin `githubSync` → `noRepo`; otro repo → `mismatch` — en Windows solo pasa en
    dev con la app instalada ausente, en Cloud o en otro repo; la UI pide conectar el repo en la app
    instalada y **nunca** sugiere `noteflow login` en Windows, que degradaría su token `safe:`). El CLI (`resolveGithubToken`, v2.10.0) usa primero el token
    de `githubSync` si lo puede leer y, si es el `safe:` de la app, la copia **solo si `owner`
    coincide** (una copia de otra conexión se ignora). Se eligió así porque el `githubSync` de Windows
    lo reescribe la app desde su caché en memoria en cada push/pull (pisaría cualquier cambio del
    CLI) y porque `lastSync`/estado siguen compartidos como hasta ahora; la copia aparte no toca nada
    de la app.
  - **macOS/Linux** (fichero propio del CLI): se escribe `githubSync` como `completeGithubLogin`
    (mismo repo conserva su estado, otro empieza limpio + borra `cli-github-state.json`).
  - **Desconectar CLI** (`planGithubDisconnect`) quita `cliGithubToken`, y en macOS/Linux también el
    `githubSync` del CLI; en Windows **nunca** el `githubSync` (es la conexión de la app). Si el CLI
    lee directamente el token de la app (token sin `safe:` porque el SO no ofrecía safeStorage)
    `canDisconnect: false` y la UI lo explica. `noteflow logout` y `completeGithubLogin` borran también
    `cliGithubToken`; el "Disconnect" de GitHub de la app borra la copia si queda huérfana
    (`dropOrphanCliGithubToken`).
  Escrituras: lectura fresca + escritura síncrona (`writeSettingsFile`) sin `await` en medio, como el
  resto de writers; un `settings.json` del CLI ilegible/corrupto **no** se reescribe (en Windows
  borraría los ajustes de la app).

## Auto-instalación de la skill

**Auto-instalación de la skill.** Para que los agentes de IA descubran la CLI sin descargar nada, la
app copia `cli/noteflow-cli/SKILL.md` a `<destino>/noteflow-cli/SKILL.md` en varios dirs de skills de
usuario (`skillAgentDestDirs()` en `electron/main.ts`):
- `~/.claude/skills/` — Claude Code (solo lee esta ruta).
- `~/.agents/skills/` — ruta de usuario del estándar Agent Skills (agentskills.io): la leen Codex (su
  única ruta de usuario), Gemini CLI, GitHub Copilot, Cursor, OpenCode, Devin, Kilo, Augment…
- `~/.codeium/windsurf/skills/` — Windsurf, **solo si ya existe `~/.codeium/windsurf`** (no se crea
  `~/.codeium` en equipos sin Windsurf).

La carpeta `cli/noteflow-cli` se bundlea vía `extraResources` (`package.json`) y en runtime
`syncSkillToAgentDirs()` resuelve el origen: empaquetado → `process.resourcesPath/cli/noteflow-cli/SKILL.md`,
dev → `__dirname/../cli/noteflow-cli/SKILL.md` (`__dirname` = `dist-electron/`). Se ejecuta en cada
arranque (fire-and-forget, best-effort): cada destino va en su propio try/catch (un fallo en uno no
impide los demás) y copia solo si el contenido difiere (auto-cura y recoge updates sin reescribir en
vano). Controlado por el setting local `exposeSkillToAgents` (default `true`) en `settings.json`; al
desactivarlo borra nuestro `SKILL.md` en todos los destinos y la carpeta `noteflow-cli` si queda vacía
(nunca toca nada más). Toggle **"CLI skill"** en Settings → AI, sección "Your notes and AI"
(`Settings/AiPanel.tsx`), IPC `app:get-skill-sync` / `app:set-skill-sync`. En la **versión Microsoft Store**
(sin CLI) `syncSkillToAgentDirs()` no hace nada —ni instala ni borra: la skill podría ser de una
instalación directa—, `app:set-skill-sync` se niega y el toggle se sustituye por una explicación
(ver `release.md` § Microsoft Store).

**Sin la app (CLI v2.9.0+), los mismos destinos con las mismas reglas** — ⚠️ tres copias de la lista que
hay que mantener en sync: `skillAgentDestDirs()` de `electron/main.ts`, `skillAgentDestDirs()` de
`cli/noteflow.js` y `install_skill` de `cli/install-cli.sh`:
- **`cli/install-cli.sh`** (headless, `curl … | sudo bash`): tras instalar el binario descarga
  `SKILL.md` de `main` y lo copia a los destinos (crea las carpetas; copia solo si difiere, `cmp`). Como
  corre con `sudo`, el home es el del **usuario real** (`SUDO_USER` → `getent passwd`; en macOS `dscl`;
  último recurso `~$SUDO_USER`, con el nombre validado antes del `eval`) y lo que crea se `chown`ea a ese
  usuario (la carpeta más alta que no existía, `-R`; o solo el fichero). Sin sudo usa `$HOME`.
  **Best-effort:** un fallo de la skill avisa y no tumba la instalación del CLI (`install_skill || true`;
  ojo: dentro de una función llamada desde `||`/`if` el `set -e` no aplica → cada paso lleva `|| return 1`).
  Re-ejecutar el instalador = actualizar CLI + skill.
- **`noteflow self-update`** (`selfUpdateSkill()` / `refreshInstalledSkills()`): tras el binario —también
  si ya estaba al día— reescribe la skill **solo donde ya existe `noteflow-cli/SKILL.md`**: nunca la
  instala donde no estaba ni la resucita si el usuario la desactivó en la app (el toggle borra las
  copias). Si no hay ninguna copia, ni descarga. Bajo `sudo` resuelve el home con `SUDO_USER`
  (`skillHome()`); como solo sobrescribe ficheros existentes, conservan su propietario. Best-effort:
  un fallo solo emite un `Warning:` por stderr. Tests en `tests/cli/skillUpdate.test.ts`.
- ⚠️ Con la app instalada, cada arranque re-sincroniza la skill a la versión **empaquetada**: tras un
  `self-update` la skill de `main` dura hasta el siguiente arranque de una app más antigua, que la
  devuelve a la suya (el `noteflow.js` actualizado se queda) — desfase temporal y aceptado.
