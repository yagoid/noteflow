# CLI: logins, conexión desde la app e instalación de la skill

- [Logins en dos pasos para agentes](#logins-en-dos-pasos-para-agentes)
- [Pista `desktopApp` en `status --json`](#pista-desktopapp-en-status---json)
- [Origen del dir de notas en el CLI](#origen-del-dir-de-notas-en-el-cli)
- [Conectar también el CLI desde la app](#conectar-también-el-cli-desde-la-app)
- [Auto-instalación de la skill](#auto-instalación-de-la-skill)

## Logins en dos pasos para agentes

Un agente de IA no tiene stdin (el `cloud login` interactivo sale con exit 1 sin él) ni puede dejar un
comando bloqueado ~15 min (el polling del Device Flow). Por eso los dos logins tienen una variante no
interactiva y no bloqueante, y al humano solo le queda autorizar en GitHub o dar el código del email.

- **Cloud:** `cloud login <email> --send-code` envía el OTP y sale con 0; `--code <código>` **no**
  reenvía email y gasta **un** `/verify` (inválido o caducado → exit 1, reintentable). Lo que pasa tras
  obtener la sesión (`finishCloudLogin`: cuenta, puerta del origen y `--merge`, claves, pull en managed,
  `--no-pull`) es **la misma función** para el flujo interactivo y `--code`.
- **GitHub:** `login [repo] --no-wait` pide el device code, lo imprime (con `--json`, `{ verificationUri,
  userCode, expiresAt, repo }`) y guarda la concesión pendiente en `settings.cliGithubLogin` (clave propia
  del CLI, 0600). `login --finish` la valida (ausente, mal formada o caducada → exit 1 pidiendo
  `--no-wait`), hace el polling con el primer intento inmediato y sigue por `completeGithubLogin`, el mismo
  final que el login interactivo.
  - El pendiente se borra en cuanto el polling termina (token, caducado o error definitivo). Un fallo de
    red **durante** el polling (o el timeout de la herramienta del agente) lo conserva y basta repetir
    `--finish`. Uno **después** de recibir el token no: GitHub da un token por device code, así que el
    pendiente se borra antes de conectar.
  - **Repo con `--finish`:** manda el del pendiente; uno distinto es error sin tocar nada
    (`resolveFinishRepo`). Nunca se cambia de repo en silencio.

Tests: `tests/cli/agentLogin.test.ts`.

## Pista `desktopApp` en `status --json`

`status --json` y `cloud status --json` traen `desktopApp: { cloudSignedIn, cloudSyncEnabled, cloudEmail?,
github: { owner, repo } | null }`, leído del `settings.json` de la app (`desktopSettingsCandidates`:
`<appData>/NoteFlow/settings.json`; en Windows es el mismo fichero que el del CLI, en macOS/Linux otro), o
`null` si no se encuentra. Así el agente propone al usuario el mismo backend que usa en la app (protocolo
en `cli/noteflow-cli/SKILL.md` § "Ofrécete a activar el sync").

- En Linux **no** se mira `~/.config/noteflow` como respaldo: es el fichero del propio CLI y existe sin la
  app (daría un falso «no» en vez de `null`).
- **Única excepción a «nunca leer `settings.account`»:** solo la presencia de la sesión (misma regla que
  `getAccountStatus`) y el email, que la app guarda en claro. El token nunca sale.
- `github` es owner/repo del `githubSync` de la app, sin token: en macOS/Linux el `githubSync` del CLI vive
  en otro fichero y esta es la única forma de saberlo.

## Origen del dir de notas en el CLI

Cambiar de repo (`login`) o de cuenta (`cloud login`) con notas sincronizables del anterior en disco no
sincroniza: guarda la conexión, no hace el pull y explica; `push`/`pull` salen con exit 1 y las escrituras
quedan en local con una línea `Not synced to …` hasta `noteflow origin merge` / `--merge`, o se cancela con
`logout` / `cloud logout`. **No interactivo a propósito** (lo usan agentes y scripts); «usar solo lo
remoto» es de la app. Detalle: GitHub en `.agents/context/sync/cli-github.md` § "Origen del dir de notas en el CLI"; Cloud
en `.agents/context/cloud/cli.md` § "Origen del dir de notas en el CLI"; el modelo, en
`.agents/context/sync/origin.md`; protocolo del agente en la skill `noteflow-cli` (§ "Notas de otro repo o
cuenta").

## Conectar también el CLI desde la app

Ajustes → Sync, fila «noteflow CLI» de la vista general (`CliConnectRow`, hook `useCliConnect`): da al CLI
**su propio** acceso al backend activo. IO en `electron/cliConnect.ts`, reglas puras en
`electron/cliConnectLogic.ts` (tests en `tests/electron/cliConnectLogic.test.ts`).

- El estado se lee del `settings.json` **del CLI** (`cliSettingsPath`, espejo de `getSettingsDir()`): un
  CLI conectado desde la terminal sale como conectado.
- Con la elección de origen de ese backend pendiente, Connect queda deshabilitado y main responde
  `originChoicePending` (`.agents/context/sync/origin.md`).
- **Versión Microsoft Store:** no lleva CLI (en Windows solo llega con el instalador NSIS), así que la
  fila solo explica —nunca el estado/Desconectar de un `cliAccount` heredado de una instalación directa— y
  `cliConnect.ts` responde `cliMissing` (`.agents/context/release.md` § "Microsoft Store").

### Cloud: el CLI hace su propio login

La app ejecuta el CLI empaquetado (`resources/cli/noteflow.js`; en dev `cli/noteflow.js`) con
`process.execPath` + `ELECTRON_RUN_AS_NODE=1` (sin Node instalado; stdin cerrado, timeout 60 s):
`cloud login <email> --send-code` y luego `--code <código> --no-pull` (la app ya sincroniza esas notas).
**Nunca se comparte la sesión de la app**: GoTrue rota el refresh token. Desconectar = `cloud logout` del
CLI. Si las claves de la cuenta son **e2ee**, la sección avisa: el CLI solo sincroniza desbloqueando con
la passphrase (prompt o `NOTEFLOW_CLOUD_PASSPHRASE`), así que «CLI connected» no implica que un agente
pueda sincronizar.

### GitHub: copia del token tras confirmar

El CLI guarda el token en base64, sin el llavero del sistema (lo dice el diálogo; decisión:
`.agents/decisions/architecture-cli-secrets-base64.md`). **Regla dura: nunca
sobrescribir ni degradar el `githubSync.encryptedToken` cifrado (`safe:`) de la app.** `planGithubConnect`:

- **Windows** (`isCliSettingsShared`: `%APPDATA%\noteflow` es el userData de la app instalada, también con
  `npm run dev`) o cualquier `githubSync` con token ilegible para el CLI → el `githubSync` no se toca; el
  token va a la clave propia **`cliGithubToken` = `{ owner, token }`**, solo si ese `githubSync` es el
  mismo owner/repo (si no, `noRepo` / `mismatch`). La UI **nunca** sugiere `noteflow login` en Windows:
  degradaría el token `safe:` de la app. `resolveGithubToken` usa primero el token de `githubSync` si lo
  puede leer y, si es el `safe:` de la app, la copia **solo si `owner` coincide**. Decisión:
  `.agents/decisions/cli-github-token-copy.md`.
- **macOS/Linux** (fichero propio del CLI): se escribe `githubSync` como `completeGithubLogin`.
- **Desconectar** (`planGithubDisconnect`) quita `cliGithubToken` y, en macOS/Linux, el `githubSync` del
  CLI; en Windows **nunca** el `githubSync` (es la conexión de la app). Si el CLI lee directamente el
  token de la app (sin `safe:` porque el SO no ofrecía safeStorage), `canDisconnect: false`. `noteflow
  logout` y `completeGithubLogin` borran también `cliGithubToken`; el Disconnect de GitHub de la app borra
  la copia si queda huérfana (`dropOrphanCliGithubToken`).
- **Escrituras:** lectura fresca + escritura síncrona sin `await` en medio; un `settings.json` del CLI
  ilegible **no** se reescribe (en Windows borraría los ajustes de la app).

## Auto-instalación de la skill

La app copia `cli/noteflow-cli/SKILL.md` a `<destino>/noteflow-cli/SKILL.md` en los dirs de skills de
usuario de los agentes, para que la descubran sin descargar nada:

- `~/.claude/skills/` — Claude Code (solo lee esta ruta).
- `~/.agents/skills/` — ruta de usuario del estándar Agent Skills: Codex (su única ruta de usuario),
  Gemini CLI, GitHub Copilot, Cursor, OpenCode y otros.
- `~/.codeium/windsurf/skills/` — Windsurf, **solo si ya existe `~/.codeium/windsurf`** (no se crea
  `~/.codeium` en equipos sin Windsurf).

**Tres copias de la lista que hay que mantener iguales:** `skillAgentDestDirs()` de `electron/main.ts`,
`skillAgentDestDirs()` de `cli/noteflow.js` e `install_skill` de `cli/install-cli.sh`.

### Desde la app

`syncSkillToAgentDirs()` en cada arranque, best-effort: cada destino en su propio try/catch y copia solo
si el contenido difiere. Origen: `cli/noteflow-cli` va en `extraResources`. Lo controla el ajuste local
`exposeSkillToAgents` (toggle «CLI skill» en Ajustes → AI); al desactivarlo borra nuestro `SKILL.md` en
todos los destinos y la carpeta `noteflow-cli` si queda vacía, nunca nada más. En la **versión Microsoft
Store** no hace nada (ni instala ni borra: la skill podría ser de una instalación directa) y el toggle se
sustituye por una explicación.

### Sin la app

- **`cli/install-cli.sh`** (headless, `curl … | sudo bash`): tras instalar el binario descarga `SKILL.md`
  de `main` y lo copia a los destinos. Con `sudo`, el home es el del **usuario real** (`SUDO_USER`, con el
  nombre validado antes del `eval`) y lo creado se `chown`ea a ese usuario. Best-effort: un fallo de la
  skill no tumba la instalación (`install_skill || true`). Trampa: dentro de una función llamada desde
  `||`/`if` el `set -e` no aplica, así que cada paso lleva `|| return 1`. Re-ejecutar el instalador =
  actualizar CLI + skill.
- **`noteflow self-update`** (`refreshInstalledSkills()`): tras el binario, aunque ya estuviera al día,
  reescribe la skill **solo donde ya existe `noteflow-cli/SKILL.md`**: nunca la instala donde no estaba ni
  la resucita si el usuario la desactivó en la app. Bajo `sudo` resuelve el home con `SUDO_USER`
  (`skillHome()`). Best-effort: un fallo solo da un `Warning:`. Tests: `tests/cli/skillUpdate.test.ts`.
- **Desfase aceptado:** con la app instalada, cada arranque devuelve la skill a la versión empaquetada;
  tras un `self-update`, la de `main` dura hasta el siguiente arranque de una app más antigua (el
  `noteflow.js` actualizado se queda).
